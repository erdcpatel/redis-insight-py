// Glassmorphic interactive dialog modal system for RedisInsight (Zero native popups)
import { escapeHtml } from "./state.js";

/**
 * Show a sleek glassmorphic confirmation modal.
 * @param {Object} options
 * @param {string} options.title - Dialog header title
 * @param {string} options.message - Confirmation explanation message
 * @param {string} [options.confirmText="Confirm"] - Text for confirmation button
 * @param {string} [options.cancelText="Cancel"] - Text for cancel button
 * @param {boolean} [options.danger=false] - Whether this is a destructive action
 * @returns {Promise<boolean>}
 */
export function showConfirmDialog({
  title,
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  danger = false
}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop dialog-backdrop active";

    const cardClass = danger ? "custom-dialog-card custom-dialog-danger" : "custom-dialog-card";
    const btnClass = danger ? "btn btn-danger" : "btn btn-primary";
    const iconSvg = danger
      ? `<svg class="custom-dialog-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`
      : `<svg class="custom-dialog-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;

    backdrop.innerHTML = `
      <div class="${cardClass}" role="dialog" aria-modal="true">
        <div class="custom-dialog-header">
          ${iconSvg}
          <h3 class="custom-dialog-title">${escapeHtml(title)}</h3>
        </div>
        <div class="custom-dialog-body">
          ${escapeHtml(message)}
        </div>
        <div class="custom-dialog-footer">
          <button type="button" class="btn btn-secondary custom-dialog-btn" id="dialogBtnCancel">${escapeHtml(cancelText)}</button>
          <button type="button" class="${btnClass} custom-dialog-btn-confirm" id="dialogBtnConfirm">${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const cleanup = (value) => {
      document.removeEventListener("keydown", handleKey);
      backdrop.classList.remove("active");
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      resolve(value);
    };

    const handleKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cleanup(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        cleanup(true);
      }
    };

    document.addEventListener("keydown", handleKey);

    const btnCancel = backdrop.querySelector("#dialogBtnCancel");
    const btnConfirm = backdrop.querySelector("#dialogBtnConfirm");

    if (btnCancel) btnCancel.addEventListener("click", () => cleanup(false));
    if (btnConfirm) btnConfirm.addEventListener("click", () => cleanup(true));

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup(false);
    });

    // Auto-focus
    if (danger && btnCancel) {
      btnCancel.focus();
    } else if (btnConfirm) {
      btnConfirm.focus();
    }
  });
}

/**
 * Show a sleek glassmorphic prompt modal for text or number input.
 * @param {Object} options
 * @param {string} options.title - Dialog header title
 * @param {string} options.message - Explanation message
 * @param {string} [options.defaultValue=""] - Pre-filled input value
 * @param {string} [options.placeholder=""] - Input placeholder
 * @param {string} [options.inputType="text"] - HTML input type (text, number)
 * @param {string} [options.confirmText="Save"] - Confirmation button text
 * @param {string} [options.cancelText="Cancel"] - Cancel button text
 * @returns {Promise<string | null>}
 */
export function showPromptDialog({
  title,
  message,
  defaultValue = "",
  placeholder = "",
  inputType = "text",
  confirmText = "Save",
  cancelText = "Cancel"
}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop dialog-backdrop active";

    backdrop.innerHTML = `
      <div class="custom-dialog-card" role="dialog" aria-modal="true">
        <div class="custom-dialog-header">
          <svg class="custom-dialog-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
          <h3 class="custom-dialog-title">${escapeHtml(title)}</h3>
        </div>
        <div class="custom-dialog-body">
          <label class="custom-dialog-label" for="dialogPromptInput">${escapeHtml(message)}</label>
          <input type="${escapeHtml(inputType)}" id="dialogPromptInput" class="custom-dialog-input" value="${escapeHtml(defaultValue)}" placeholder="${escapeHtml(placeholder)}" />
        </div>
        <div class="custom-dialog-footer">
          <button type="button" class="btn btn-secondary custom-dialog-btn" id="dialogBtnCancel">${escapeHtml(cancelText)}</button>
          <button type="button" class="btn btn-primary custom-dialog-btn-confirm" id="dialogBtnConfirm">${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const input = backdrop.querySelector("#dialogPromptInput");
    if (input) {
      input.focus();
      input.select();
    }

    const cleanup = (value) => {
      document.removeEventListener("keydown", handleKey);
      backdrop.classList.remove("active");
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      resolve(value);
    };

    const handleKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cleanup(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        cleanup(input ? input.value : "");
      }
    };

    document.addEventListener("keydown", handleKey);

    const btnCancel = backdrop.querySelector("#dialogBtnCancel");
    const btnConfirm = backdrop.querySelector("#dialogBtnConfirm");

    if (btnCancel) btnCancel.addEventListener("click", () => cleanup(null));
    if (btnConfirm) btnConfirm.addEventListener("click", () => cleanup(input ? input.value : ""));

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup(null);
    });
  });
}

/**
 * Show a sleek glassmorphic modal for adding a hash field & value.
 * @param {string} keyName - Target hash key name
 * @returns {Promise<{ field: string, value: string } | null>}
 */
export function showAddHashFieldDialog(keyName) {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop dialog-backdrop active";

    backdrop.innerHTML = `
      <div class="custom-dialog-card custom-dialog-wide" role="dialog" aria-modal="true">
        <div class="custom-dialog-header">
          <svg class="custom-dialog-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <h3 class="custom-dialog-title">Add Field to Hash</h3>
        </div>
        <div class="custom-dialog-body">
          <div class="custom-dialog-target">
            Target Hash: <code>${escapeHtml(keyName)}</code>
          </div>
          <div style="margin-bottom: 0.85rem;">
            <label class="custom-dialog-field-label" for="dialogHashFieldName">Field Name</label>
            <input type="text" id="dialogHashFieldName" class="custom-dialog-input" placeholder="e.g. email, status, count" />
          </div>
          <div>
            <label class="custom-dialog-field-label" for="dialogHashFieldValue">Field Value</label>
            <textarea id="dialogHashFieldValue" rows="3" class="custom-dialog-input custom-dialog-textarea" placeholder="Enter field content / JSON..."></textarea>
          </div>
        </div>
        <div class="custom-dialog-footer">
          <button type="button" class="btn btn-secondary custom-dialog-btn" id="dialogBtnCancel">Cancel</button>
          <button type="button" class="btn btn-primary custom-dialog-btn-confirm" id="dialogBtnConfirm">Add Field</button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const fieldInput = backdrop.querySelector("#dialogHashFieldName");
    const valInput = backdrop.querySelector("#dialogHashFieldValue");
    if (fieldInput) fieldInput.focus();

    const cleanup = (value) => {
      document.removeEventListener("keydown", handleKey);
      backdrop.classList.remove("active");
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      resolve(value);
    };

    const handleKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cleanup(null);
      }
    };

    document.addEventListener("keydown", handleKey);

    const btnCancel = backdrop.querySelector("#dialogBtnCancel");
    const btnConfirm = backdrop.querySelector("#dialogBtnConfirm");

    if (btnCancel) btnCancel.addEventListener("click", () => cleanup(null));
    if (btnConfirm) {
      btnConfirm.addEventListener("click", () => {
        const field = fieldInput ? fieldInput.value.trim() : "";
        const value = valInput ? valInput.value : "";
        if (!field) {
          fieldInput?.focus();
          return;
        }
        cleanup({ field, value });
      });
    }

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup(null);
    });
  });
}
