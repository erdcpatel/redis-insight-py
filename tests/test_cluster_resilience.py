import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from redis.asyncio.cluster import RedisCluster

from app.models import NodeStat
from app.redis_manager import RedisManager


def _fake_cluster_node(name: str, server_type: str = "primary"):
    return SimpleNamespace(name=name, server_type=server_type)


def test_get_status_degrades_gracefully_with_one_unreachable_primary():
    """When 1 cluster primary is unreachable, get_status stays connected, marks cluster_state=fail, and preserves env/conn_type."""
    mgr = RedisManager()
    conn_id = "cluster-test-1"
    conn_info = {
        "id": conn_id,
        "name": "Dev 6-Node Cluster",
        "host": "127.0.0.1",
        "port": 7000,
        "db": 0,
        "env": "DEV",
        "conn_type": "cluster",
        "read_only": False,
    }
    n0 = _fake_cluster_node("127.0.0.1:7000", "primary")
    n1 = _fake_cluster_node("127.0.0.1:7001", "primary")

    mock_cluster = MagicMock(spec=RedisCluster)
    mock_cluster.get_nodes.return_value = [n0, n1]
    mock_cluster.ping = AsyncMock(return_value=True)
    mock_cluster.info = AsyncMock(side_effect=lambda section, **kw: {
        "server": {"redis_version": "7.4.12", "uptime_in_days": 1},
        "memory": {"used_memory_human": "3.00M"},
        "clients": {"connected_clients": 4},
        "cluster": {"cluster_enabled": 1, "cluster_state": "ok"},
    }[section])
    mock_cluster.execute_command = AsyncMock(return_value="cluster_state:ok\r\ncluster_known_nodes:6\r\n")

    node_stats = [
        NodeStat(node="127.0.0.1:7000", role="master", keys=10, used_memory=3_000_000, used_memory_human="3.00M", connected_clients=4),
        NodeStat(node="127.0.0.1:7001", role="master", keys=None, error="Connection refused"),
    ]

    with patch.object(mgr, "get_conn_info", return_value=conn_info), \
         patch.object(mgr, "get_client", new=AsyncMock(return_value=mock_cluster)), \
         patch.object(mgr, "_cluster_node_stats", new=AsyncMock(return_value=node_stats)):
        status = asyncio.run(mgr.get_status(conn_id))

    assert status.connected is True
    assert status.is_cluster is True
    assert status.env == "DEV"
    assert status.conn_type == "cluster"
    assert status.cluster_state == "fail"
    assert status.dbsize == 10
    assert status.error and "127.0.0.1:7001" in status.error


def test_get_status_preserves_env_and_conn_type_when_disconnected():
    """When get_status fails completely, env, conn_type, and is_cluster are preserved instead of defaulting to LOCAL/standalone."""
    mgr = RedisManager()
    conn_id = "cluster-test-2"
    conn_info = {
        "id": conn_id,
        "name": "Prod Cluster",
        "host": "10.0.0.1",
        "port": 7000,
        "db": 0,
        "env": "PROD",
        "conn_type": "cluster",
        "read_only": True,
    }

    with patch.object(mgr, "get_conn_info", return_value=conn_info), \
         patch.object(mgr, "get_client", new=AsyncMock(side_effect=ConnectionError("Connection refused"))):
        status = asyncio.run(mgr.get_status(conn_id))

    assert status.connected is False
    assert status.env == "PROD"
    assert status.conn_type == "cluster"
    assert status.is_cluster is True
    assert "Connection refused" in (status.error or "")


def test_analyze_memory_partial_cluster_scan_warns_instead_of_healthy():
    """When 1 cluster primary is down during sample memory scan, healthy primaries are profiled and a partial-scan warning is returned."""
    mgr = RedisManager()
    n0 = _fake_cluster_node("127.0.0.1:7000", "primary")
    n1 = _fake_cluster_node("127.0.0.1:7001", "primary")

    mock_cluster = MagicMock(spec=RedisCluster)
    mock_cluster.get_primaries.return_value = [n0, n1]

    async def fake_scan(cursor=0, match="*", count=50, target_nodes=None):
        if target_nodes is n1:
            raise ConnectionError("Error 111 connecting to 127.0.0.1:7001. Connection refused.")
        return 0, ["k:1"]

    mock_cluster.scan = AsyncMock(side_effect=fake_scan)
    mock_cluster.type = AsyncMock(return_value="string")
    mock_cluster.memory_usage = AsyncMock(return_value=64)
    mock_cluster.ttl = AsyncMock(return_value=600)
    mock_cluster.strlen = AsyncMock(return_value=10)
    mock_cluster.dbsize = AsyncMock(side_effect=ConnectionError("primary down"))

    with patch.object(mgr, "get_client", new=AsyncMock(return_value=mock_cluster)):
        res = asyncio.run(mgr.analyze_memory(sample_size=100, pattern="*", scan_mode="sample"))

    assert res.sampled_count == 1
    assert any("Partial Cluster Scan" in r and "127.0.0.1:7001" in r for r in res.recommendations)
    assert not any("Memory profile is healthy" in r for r in res.recommendations)


def test_analyze_memory_raises_when_all_cluster_primaries_unreachable():
    """When all cluster primaries are unreachable during memory scan, analyze_memory raises ConnectionError."""
    mgr = RedisManager()
    n0 = _fake_cluster_node("127.0.0.1:7000", "primary")

    mock_cluster = MagicMock(spec=RedisCluster)
    mock_cluster.get_primaries.return_value = [n0]
    mock_cluster.scan = AsyncMock(side_effect=ConnectionError("Connection refused"))

    with patch.object(mgr, "get_client", new=AsyncMock(return_value=mock_cluster)):
        with pytest.raises(ConnectionError, match="All cluster primary nodes unreachable"):
            asyncio.run(mgr.analyze_memory(sample_size=100, pattern="*", scan_mode="sample"))


def test_analyze_memory_samples_all_shards_even_when_first_shard_has_many_keys():
    """When primary 0 returns >= sample_size keys in one batch, primary 1 is still sampled/checked."""
    mgr = RedisManager()
    n0 = _fake_cluster_node("127.0.0.1:7000", "primary")
    n1 = _fake_cluster_node("127.0.0.1:7001", "primary")

    mock_cluster = MagicMock(spec=RedisCluster)
    mock_cluster.get_primaries.return_value = [n0, n1]

    async def fake_scan(cursor=0, match="*", count=50, target_nodes=None):
        if target_nodes is n1:
            raise ConnectionError("Connection refused")
        return 0, [f"n0:k{i}" for i in range(100)]

    mock_cluster.scan = AsyncMock(side_effect=fake_scan)
    mock_cluster.type = AsyncMock(return_value="string")
    mock_cluster.memory_usage = AsyncMock(return_value=64)
    mock_cluster.ttl = AsyncMock(return_value=600)
    mock_cluster.strlen = AsyncMock(return_value=10)
    mock_cluster.dbsize = AsyncMock(side_effect=ConnectionError("primary down"))

    with patch.object(mgr, "get_client", new=AsyncMock(return_value=mock_cluster)):
        res = asyncio.run(mgr.analyze_memory(sample_size=50, pattern="*", scan_mode="sample"))

    assert any("Partial Cluster Scan" in r and "127.0.0.1:7001" in r for r in res.recommendations)
