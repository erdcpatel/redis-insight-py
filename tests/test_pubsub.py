import json
import os
from unittest.mock import AsyncMock, patch
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db import init_db, create_connection, list_connections
from app.redis_manager import redis_manager

client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_test_db():
    init_db()
    old_env = os.environ.get("APP_READONLY")
    if "APP_READONLY" in os.environ:
        del os.environ["APP_READONLY"]

    old_selected = redis_manager._selected_conn_id
    old_conn_infos = dict(redis_manager._conn_infos)
    old_clients = dict(redis_manager._clients)

    # Ensure Local Redis is active
    local_conns = [c for c in list_connections() if c["name"] == "Local Redis"]
    if local_conns:
        client.post(f"/api/connections/{local_conns[0]['id']}/activate")
    else:
        conn = create_connection({
            "name": "Local Redis",
            "host": "localhost",
            "port": 6379,
            "env": "LOCAL",
        })
        client.post(f"/api/connections/{conn['id']}/activate")

    yield

    if old_env is not None:
        os.environ["APP_READONLY"] = old_env
    elif "APP_READONLY" in os.environ:
        del os.environ["APP_READONLY"]

    redis_manager._selected_conn_id = old_selected
    redis_manager._conn_infos = old_conn_infos
    redis_manager._clients = old_clients


def test_publish_message_success():
    """POST /api/pubsub/publish publishes message and returns receiver count."""
    resp = client.post("/api/pubsub/publish", json={
        "channel": "notifications",
        "message": "Hello Redis World"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["channel"] == "notifications"
    assert isinstance(data["receivers"], int)


def test_publish_empty_channel_fails():
    """POST /api/pubsub/publish with empty channel should return 400 or 422."""
    resp = client.post("/api/pubsub/publish", json={
        "channel": "   ",
        "message": "Payload"
    })
    assert resp.status_code in (400, 422)


def test_publish_readonly_mode_forbidden():
    """POST /api/pubsub/publish should return 403 Forbidden when read-only mode is active."""
    # Test global read-only
    os.environ["APP_READONLY"] = "true"
    resp = client.post("/api/pubsub/publish", json={
        "channel": "notifications",
        "message": "Will be rejected"
    })
    assert resp.status_code == 403
    assert "read-only mode" in resp.json()["detail"].lower()

    # Test connection-level read-only (PROD default)
    del os.environ["APP_READONLY"]
    prod_conn = create_connection({
        "name": "PubSub Prod Cluster",
        "env": "PROD",
        "host": "localhost",
        "port": 6379,
    })
    resp_prod = client.post(
        f"/api/pubsub/publish?conn_id={prod_conn['id']}",
        json={"channel": "alerts", "message": "Prod alert"}
    )
    assert resp_prod.status_code == 403
    assert "read-only mode is active" in resp_prod.json()["detail"].lower()


def test_websocket_lifecycle_and_ping():
    """WebSocket /api/ws/pubsub connects, greets, and handles ping/pong."""
    with client.websocket_connect("/api/ws/pubsub") as ws:
        greeting = ws.receive_json()
        assert greeting["type"] == "connected"

        # Send ping
        ws.send_json({"action": "ping"})
        pong = ws.receive_json()
        assert pong["type"] == "pong"
        assert "timestamp" in pong


def test_websocket_subscribe_and_publish_stream():
    """WebSocket receives live messages published to subscribed channels."""
    test_channel = "test-live-channel"
    test_msg = "Live message from automated test"

    with client.websocket_connect("/api/ws/pubsub") as ws:
        greeting = ws.receive_json()
        assert greeting["type"] == "connected"

        # Subscribe to channel
        ws.send_json({"action": "subscribe", "channel": test_channel})
        sub_ack = ws.receive_json()
        assert sub_ack["type"] == "subscribe"
        assert sub_ack["channel"] == test_channel

        # Publish a message via HTTP endpoint
        pub_resp = client.post("/api/pubsub/publish", json={
            "channel": test_channel,
            "message": test_msg
        })
        assert pub_resp.status_code == 200
        assert pub_resp.json()["receivers"] >= 1

        # Receive published message via WebSocket
        msg = ws.receive_json()
        assert msg["type"] == "message"
        assert msg["channel"] == test_channel
        assert msg["data"] == test_msg
        assert msg["size"] == len(test_msg)

        # Unsubscribe
        ws.send_json({"action": "unsubscribe", "channel": test_channel})
        unsub_ack = ws.receive_json()
        assert unsub_ack["type"] == "unsubscribe"
        assert unsub_ack["channel"] == test_channel


def test_websocket_pattern_subscribe_and_stream():
    """WebSocket receives live messages for glob pattern subscriptions (psubscribe)."""
    pattern = "orders:*"
    channel = "orders:us-east:123"
    payload = json.dumps({"order_id": 123, "amount": 99.99})

    with client.websocket_connect("/api/ws/pubsub") as ws:
        greeting = ws.receive_json()
        assert greeting["type"] == "connected"

        # Subscribe with pattern
        ws.send_json({"action": "psubscribe", "pattern": pattern})
        psub_ack = ws.receive_json()
        assert psub_ack["type"] == "psubscribe"
        assert psub_ack["channel"] == pattern

        # Publish matching message
        pub_resp = client.post("/api/pubsub/publish", json={
            "channel": channel,
            "message": payload
        })
        assert pub_resp.status_code == 200
        assert pub_resp.json()["receivers"] >= 1

        # Receive pmessage
        pmsg = ws.receive_json()
        assert pmsg["type"] == "pmessage"
        assert pmsg["pattern"] == pattern
        assert pmsg["channel"] == channel
        assert pmsg["data"] == payload

        # Cleanly unsubscribe pattern
        ws.send_json({"action": "punsubscribe", "pattern": pattern})
        punsub_ack = ws.receive_json()
        assert punsub_ack["type"] == "punsubscribe"


def test_websocket_unknown_action():
    """WebSocket receives error message on unsupported action."""
    with client.websocket_connect("/api/ws/pubsub") as ws:
        ws.receive_json()  # greeting
        ws.send_json({"action": "foobar"})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert "foobar" in err["message"]


def test_websocket_malformed_and_non_dict_payloads():
    """WebSocket gracefully handles non-dict JSON and invalid action types without crashing."""
    with client.websocket_connect("/api/ws/pubsub") as ws:
        ws.receive_json()  # greeting

        # Non-dict JSON integer
        ws.send_text("12345")
        err1 = ws.receive_json()
        assert err1["type"] == "error"
        assert "JSON object" in err1["message"]

        # Non-dict JSON string
        ws.send_text('"hello string"')
        err2 = ws.receive_json()
        assert err2["type"] == "error"
        assert "JSON object" in err2["message"]

        # Non-string action
        ws.send_json({"action": 999})
        err3 = ws.receive_json()
        assert err3["type"] == "error"
        assert "999" in err3["message"]

        # Empty subscription target
        ws.send_json({"action": "subscribe", "channel": "   "})
        err4 = ws.receive_json()
        assert err4["type"] == "error"
        assert "No valid channel" in err4["message"]

        # WebSocket is still alive and responsive to ping
        ws.send_json({"action": "ping"})
        pong = ws.receive_json()
        assert pong["type"] == "pong"


def test_publish_message_cluster_support():
    """POST /api/pubsub/publish works seamlessly with RedisCluster targeting default ClusterNode."""
    from redis.asyncio.cluster import RedisCluster, ClusterNode

    default_node = ClusterNode("127.0.0.1", 7000)
    mock_cluster = AsyncMock(spec=RedisCluster)
    mock_cluster.get_default_node.return_value = default_node
    mock_cluster.ping = AsyncMock(return_value=True)
    mock_cluster.execute_command.return_value = 3

    with patch("app.redis_manager.redis_manager.get_client", return_value=mock_cluster):
        resp = client.post("/api/pubsub/publish", json={
            "channel": "cluster-channel",
            "message": "Cluster payload"
        })
        assert resp.status_code == 200
        data = resp.json()
        assert data["channel"] == "cluster-channel"
        assert data["receivers"] == 3
        mock_cluster.execute_command.assert_called_once_with(
            "PUBLISH", "cluster-channel", "Cluster payload", target_nodes=default_node
        )


def test_publish_message_cluster_fallback_when_default_node_down():
    """POST /api/pubsub/publish probes default node with PING and falls back to RANDOM if unreachable."""
    from redis.asyncio.cluster import RedisCluster, ClusterNode
    from redis.exceptions import ConnectionError as RedisConnectionError

    default_node = ClusterNode("127.0.0.1", 7000)
    mock_cluster = AsyncMock(spec=RedisCluster)
    mock_cluster.get_default_node.return_value = default_node
    mock_cluster.ping = AsyncMock(side_effect=RedisConnectionError("default node down"))
    mock_cluster.execute_command.return_value = 1

    with patch("app.redis_manager.redis_manager.get_client", return_value=mock_cluster):
        resp = client.post("/api/pubsub/publish", json={
            "channel": "cluster-channel",
            "message": "Fallback payload"
        })
        assert resp.status_code == 200
        assert resp.json()["receivers"] == 1
        mock_cluster.execute_command.assert_called_once_with(
            "PUBLISH", "cluster-channel", "Fallback payload", target_nodes=RedisCluster.RANDOM
        )


def test_publish_message_cluster_does_not_retry_publish_on_timeout():
    """POST /api/pubsub/publish must not retry PUBLISH itself after a lost reply / timeout."""
    from redis.asyncio.cluster import RedisCluster, ClusterNode
    from redis.exceptions import TimeoutError as RedisTimeoutError

    default_node = ClusterNode("127.0.0.1", 7000)
    mock_cluster = AsyncMock(spec=RedisCluster)
    mock_cluster.get_default_node.return_value = default_node
    mock_cluster.ping = AsyncMock(return_value=True)
    mock_cluster.execute_command.side_effect = RedisTimeoutError("reply timed out")

    with patch("app.redis_manager.redis_manager.get_client", return_value=mock_cluster):
        resp = client.post("/api/pubsub/publish", json={
            "channel": "cluster-channel",
            "message": "No duplicate"
        })
        assert resp.status_code == 504
        mock_cluster.execute_command.assert_called_once()


def test_publish_message_cluster_dict_response():
    """POST /api/pubsub/publish sums receiver counts when cluster returns per-node dict."""
    from redis.asyncio.cluster import RedisCluster

    mock_cluster = AsyncMock(spec=RedisCluster)
    mock_cluster.execute_command.return_value = {"node1": 2, "node2": 3}

    with patch("app.redis_manager.redis_manager.get_client", return_value=mock_cluster):
        resp = client.post("/api/pubsub/publish", json={
            "channel": "multi-node-channel",
            "message": "Broadcast"
        })
        assert resp.status_code == 200
        assert resp.json()["receivers"] == 5


def test_websocket_cluster_support():
    """WebSocket /api/ws/pubsub creates dedicated node client and cleans up for RedisCluster."""
    from redis.asyncio.cluster import RedisCluster, ClusterNode
    import redis.asyncio as aioredis

    mock_cluster = AsyncMock(spec=RedisCluster)
    mock_cluster.get_default_node.return_value = ClusterNode("127.0.0.1", 6379)

    mock_sub = AsyncMock()
    mock_sub.get_message.return_value = None
    mock_node_client = AsyncMock(spec=aioredis.Redis)
    mock_node_client.pubsub.return_value = mock_sub

    with patch("app.redis_manager.redis_manager.get_client", return_value=mock_cluster):
        with patch("redis.asyncio.Redis", return_value=mock_node_client):
            with client.websocket_connect("/api/ws/pubsub") as ws:
                greeting = ws.receive_json()
                assert greeting["type"] == "connected"
                ws.send_json({"action": "ping"})
                assert ws.receive_json()["type"] == "pong"

            # Verify cleanup
            mock_sub.unsubscribe.assert_called()
            mock_sub.punsubscribe.assert_called()
            mock_node_client.aclose.assert_called_once()

