// FILE: src/public/js/accounts.js
// Quản lý tài khoản Vbee: phân trang, tìm kiếm, lọc, thêm 1 / thêm nhiều, sửa, xóa 1 / xóa nhiều

const accState = {
    page: 1,
    limit: 20,
    totalPages: 1,
    filteredTotal: 0,
    search: "",
    status: "all",
    items: [],
    selectedEmails: new Set(),
    revealedPasswords: new Set(),
    addMode: "single" // 'single' | 'bulk'
};

let accSearchTimer = null;

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// --- TẢI DANH SÁCH TÀI KHOẢN CÓ PHÂN TRANG ---
async function loadAccountsManager(page = accState.page) {
    accState.page = page;
    const tbody = document.getElementById("accManagerTableBody");
    if (!tbody) return;

    tbody.innerHTML = `<tr><td colspan="7" class="py-10 text-center text-slate-500">⏳ Đang tải danh sách tài khoản...</td></tr>`;

    try {
        const params = new URLSearchParams({
            page: String(accState.page),
            limit: String(accState.limit),
            search: accState.search,
            status: accState.status
        });

        const res = await fetch(`/api/accounts?${params.toString()}`);
        const data = await res.json();

        if (!data.success) {
            tbody.innerHTML = `<tr><td colspan="7" class="py-10 text-center text-rose-400">Lỗi: ${escapeHtml(data.message)}</td></tr>`;
            return;
        }

        accState.items = data.items || [];
        accState.page = data.page;
        accState.totalPages = data.totalPages;
        accState.filteredTotal = data.filteredTotal;

        // Cập nhật thống kê
        if (data.stats) {
            const setTxt = (id, val) => {
                const el = document.getElementById(id);
                if (el) el.innerText = val;
            };
            setTxt("accMgrTotal", data.stats.total);
            setTxt("accMgrAvail", data.stats.available);
            setTxt("accMgrUsed", data.stats.used);
            setTxt("statTotal", data.stats.total);
            setTxt("statAvail", data.stats.available);
            setTxt("statUsed", data.stats.used);
            setTxt("navAccBadge", data.stats.available);
        }

        renderAccountsTable();
        renderAccountsPagination();
        updateBulkSelectionUI();
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-10 text-center text-rose-400">Lỗi kết nối: ${escapeHtml(e.message)}</td></tr>`;
    }
}

function renderAccountsTable() {
    const tbody = document.getElementById("accManagerTableBody");
    if (!tbody) return;

    if (accState.items.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="py-14 text-center text-slate-500">
                    <div class="text-2xl mb-2">📭</div>
                    <div>Không tìm thấy tài khoản nào phù hợp.</div>
                </td>
            </tr>
        `;
        const selectAllCb = document.getElementById("accSelectAllPage");
        if (selectAllCb) selectAllCb.checked = false;
        return;
    }

    tbody.innerHTML = "";

    accState.items.forEach((acc) => {
        const tr = document.createElement("tr");
        const isChecked = accState.selectedEmails.has(acc.email);
        const isRevealed = accState.revealedPasswords.has(acc.email);

        tr.className = `hover:bg-slate-800/60 transition ${isChecked ? "bg-blue-950/30" : ""}`;

        const maskedPassword = isRevealed
            ? `<span class="font-mono text-slate-200">${escapeHtml(acc.password)}</span>`
            : `<span class="font-mono text-slate-500 tracking-widest">••••••••</span>`;

        const appPassDisplay = acc.app_password
            ? (isRevealed
                ? `<span class="font-mono text-slate-300">${escapeHtml(acc.app_password)}</span>`
                : `<span class="font-mono text-slate-500">••••••••</span>`)
            : `<span class="text-slate-600 italic">—</span>`;

        const statusBadge = acc.isUsed
            ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/15 text-rose-400 border border-rose-500/20">Đã dùng</span>`
            : `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">Sẵn sàng</span>`;

        tr.innerHTML = `
            <td class="py-2.5 px-3 text-center">
                <input type="checkbox" class="acc-row-cb cursor-pointer rounded border-slate-600 bg-slate-900"
                    data-email="${escapeHtml(acc.email)}"
                    ${isChecked ? "checked" : ""}>
            </td>
            <td class="py-2.5 px-3 text-center font-mono text-slate-500">${acc.index}</td>
            <td class="py-2.5 px-3 font-mono text-slate-200 font-medium">
                <div class="flex items-center gap-2">
                    <span class="truncate max-w-[260px]" title="${escapeHtml(acc.email)}">${escapeHtml(acc.email)}</span>
                    <button type="button" class="btn-copy-email text-slate-500 hover:text-blue-400 text-[11px]" title="Sao chép email">📋</button>
                </div>
            </td>
            <td class="py-2.5 px-3">
                <div class="flex items-center gap-2">
                    ${maskedPassword}
                    <button type="button" class="btn-toggle-pass text-slate-500 hover:text-amber-400 text-xs" title="${isRevealed ? "Ẩn mật khẩu" : "Hiện mật khẩu"}">
                        ${isRevealed ? "🙈" : "👁️"}
                    </button>
                </div>
            </td>
            <td class="py-2.5 px-3">${appPassDisplay}</td>
            <td class="py-2.5 px-3">${statusBadge}</td>
            <td class="py-2.5 px-3 text-right">
                <div class="inline-flex items-center gap-1.5">
                    <button type="button" class="btn-edit-acc px-2.5 py-1 rounded bg-slate-800 hover:bg-blue-600 text-slate-300 hover:text-white text-[11px] font-medium transition">Sửa</button>
                    <button type="button" class="btn-del-acc px-2.5 py-1 rounded bg-slate-800 hover:bg-rose-600 text-rose-400 hover:text-white text-[11px] font-medium transition">Xóa</button>
                </div>
            </td>
        `;

        // Event bindings an toàn (không nội suy chuỗi vào onclick)
        const cb = tr.querySelector(".acc-row-cb");
        cb.addEventListener("change", () => {
            if (cb.checked) accState.selectedEmails.add(acc.email);
            else accState.selectedEmails.delete(acc.email);
            tr.classList.toggle("bg-blue-950/30", cb.checked);
            updateBulkSelectionUI();
        });

        tr.querySelector(".btn-copy-email").addEventListener("click", () => {
            navigator.clipboard?.writeText(acc.email);
        });

        tr.querySelector(".btn-toggle-pass").addEventListener("click", () => {
            if (accState.revealedPasswords.has(acc.email)) {
                accState.revealedPasswords.delete(acc.email);
            } else {
                accState.revealedPasswords.add(acc.email);
            }
            renderAccountsTable();
        });

        tr.querySelector(".btn-edit-acc").addEventListener("click", () => openEditAccountModal(acc));
        tr.querySelector(".btn-del-acc").addEventListener("click", () => deleteSingleAccount(acc.email));

        tbody.appendChild(tr);
    });

    syncSelectAllPageCheckbox();
}

function renderAccountsPagination() {
    const infoEl = document.getElementById("accPaginationInfo");
    const controlsEl = document.getElementById("accPaginationControls");
    if (!infoEl || !controlsEl) return;

    const total = accState.filteredTotal;
    if (total === 0) {
        infoEl.innerText = "Hiển thị 0 / 0 tài khoản";
        controlsEl.innerHTML = "";
        return;
    }

    const start = (accState.page - 1) * accState.limit + 1;
    const end = Math.min(total, accState.page * accState.limit);
    infoEl.innerText = `Hiển thị ${start} - ${end} trong tổng số ${total} tài khoản (Trang ${accState.page}/${accState.totalPages})`;

    controlsEl.innerHTML = "";

    const makeBtn = (label, targetPage, disabled = false, active = false) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.innerText = label;
        btn.disabled = disabled;
        btn.className = active
            ? "px-2.5 py-1 rounded-md text-xs font-semibold bg-blue-600 text-white"
            : "px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed transition";
        if (!disabled && !active) {
            btn.addEventListener("click", () => loadAccountsManager(targetPage));
        }
        return btn;
    };

    controlsEl.appendChild(makeBtn("«", 1, accState.page <= 1));
    controlsEl.appendChild(makeBtn("‹", accState.page - 1, accState.page <= 1));

    // Tính danh sách số trang hiển thị gọn gàng
    const pages = [];
    const cur = accState.page;
    const maxP = accState.totalPages;

    for (let p = 1; p <= maxP; p++) {
        if (p === 1 || p === maxP || (p >= cur - 2 && p <= cur + 2)) {
            pages.push(p);
        } else if (pages[pages.length - 1] !== "...") {
            pages.push("...");
        }
    }

    pages.forEach((p) => {
        if (p === "...") {
            const span = document.createElement("span");
            span.className = "px-2 text-slate-500 text-xs";
            span.innerText = "...";
            controlsEl.appendChild(span);
        } else {
            controlsEl.appendChild(makeBtn(String(p), p, false, p === cur));
        }
    });

    controlsEl.appendChild(makeBtn("›", accState.page + 1, accState.page >= maxP));
    controlsEl.appendChild(makeBtn("»", maxP, accState.page >= maxP));
}

// --- TÌM KIẾM, LỌC, ĐỔI SỐ DÒNG/TRANG ---
function onAccountSearchInput() {
    clearTimeout(accSearchTimer);
    accSearchTimer = setTimeout(() => {
        accState.search = document.getElementById("accSearchInput").value.trim();
        loadAccountsManager(1);
    }, 250);
}

function onAccountFilterChange() {
    accState.status = document.getElementById("accStatusFilter").value;
    loadAccountsManager(1);
}

function onAccountPageSizeChange() {
    accState.limit = parseInt(document.getElementById("accPageSize").value, 10) || 20;
    loadAccountsManager(1);
}

// --- CHỌN NHIỀU / XÓA NHIỀU ---
function toggleSelectAllPage(source) {
    const checked = source.checked;
    accState.items.forEach((acc) => {
        if (checked) accState.selectedEmails.add(acc.email);
        else accState.selectedEmails.delete(acc.email);
    });
    renderAccountsTable();
    updateBulkSelectionUI();
}

function syncSelectAllPageCheckbox() {
    const cb = document.getElementById("accSelectAllPage");
    if (!cb) return;
    if (accState.items.length === 0) {
        cb.checked = false;
        return;
    }
    cb.checked = accState.items.every((acc) => accState.selectedEmails.has(acc.email));
}

function updateBulkSelectionUI() {
    const count = accState.selectedEmails.size;
    const countEl = document.getElementById("accSelectedCount");
    const btnDel = document.getElementById("btnBulkDeleteAcc");
    const banner = document.getElementById("accSelectionBanner");
    const bannerCount = document.getElementById("accBannerCount");

    if (countEl) countEl.innerText = count;
    if (btnDel) btnDel.disabled = count === 0;
    if (bannerCount) bannerCount.innerText = count;
    if (banner) {
        if (count > 0) banner.classList.remove("hidden");
        else banner.classList.add("hidden");
    }
    syncSelectAllPageCheckbox();
}

function clearAccountSelection() {
    accState.selectedEmails.clear();
    renderAccountsTable();
    updateBulkSelectionUI();
}

async function deleteSingleAccount(email) {
    if (!confirm(`Bạn có chắc muốn xóa tài khoản:\n${email}?`)) return;
    await executeDeleteAccounts([email]);
}

async function deleteSelectedAccounts() {
    const emails = Array.from(accState.selectedEmails);
    if (emails.length === 0) return alert("Bạn chưa chọn tài khoản nào để xóa!");
    if (!confirm(`Xác nhận XÓA ${emails.length} tài khoản đã chọn?\nThao tác này sẽ xóa trực tiếp khỏi file listacc.csv.`)) return;
    await executeDeleteAccounts(emails);
}

async function executeDeleteAccounts(emails) {
    try {
        const res = await fetch("/api/accounts", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ emails })
        });
        const data = await res.json();
        if (data.success) {
            emails.forEach((e) => accState.selectedEmails.delete(e));
            alert(`✅ ${data.message}`);
            await loadAccountsManager(accState.page);
        } else {
            alert(`❌ Lỗi: ${data.message}`);
        }
    } catch (e) {
        alert(`❌ Lỗi kết nối: ${e.message}`);
    }
}

// --- THÊM TÀI KHOẢN (1 TÀI KHOẢN / NHẬP NHIỀU DÒNG) ---
function openAddAccountModal() {
    document.getElementById("newAccEmail").value = "";
    document.getElementById("newAccPassword").value = "";
    document.getElementById("newAccAppPassword").value = "";
    document.getElementById("bulkAccTextarea").value = "";
    document.getElementById("bulkAccPreviewCount").innerText = "0";
    switchAddAccountTab("single");
    document.getElementById("addAccountModal").classList.remove("hidden");
    document.getElementById("newAccEmail").focus();
}

function closeAddAccountModal() {
    document.getElementById("addAccountModal").classList.add("hidden");
}

function switchAddAccountTab(mode) {
    accState.addMode = mode;
    const tabSingle = document.getElementById("addAccTabSingle");
    const tabBulk = document.getElementById("addAccTabBulk");
    const panelSingle = document.getElementById("addAccPanelSingle");
    const panelBulk = document.getElementById("addAccPanelBulk");

    if (mode === "single") {
        tabSingle.className = "py-1.5 rounded-md text-xs font-semibold bg-blue-600 text-white transition";
        tabBulk.className = "py-1.5 rounded-md text-xs font-semibold text-slate-400 hover:text-white transition";
        panelSingle.classList.remove("hidden");
        panelBulk.classList.add("hidden");
    } else {
        tabBulk.className = "py-1.5 rounded-md text-xs font-semibold bg-blue-600 text-white transition";
        tabSingle.className = "py-1.5 rounded-md text-xs font-semibold text-slate-400 hover:text-white transition";
        panelBulk.classList.remove("hidden");
        panelSingle.classList.add("hidden");
    }
}

function parseBulkAccountsText(rawText) {
    const lines = String(rawText || "").split(/\r?\n/);
    const accounts = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        // Hỗ trợ phân tách bằng dấu phẩy, gạch đứng |, chấm phẩy ; hoặc tab
        const sep = trimmed.includes("|") ? "|" : (trimmed.includes("\t") ? "\t" : (trimmed.includes(";") ? ";" : ","));
        const parts = trimmed.split(sep).map((p) => p.trim());
        const email = parts[0] || "";
        const password = parts[1] || "";
        const app_password = parts[2] || "";
        if (email && password && email.toLowerCase() !== "email") {
            accounts.push({ email, password, app_password });
        }
    }
    return accounts;
}

function updateBulkAccPreview() {
    const raw = document.getElementById("bulkAccTextarea").value;
    const parsed = parseBulkAccountsText(raw);
    document.getElementById("bulkAccPreviewCount").innerText = parsed.length;
}

async function submitAddAccount() {
    const btn = document.getElementById("btnSubmitAddAcc");
    const oldText = btn.innerText;
    btn.disabled = true;
    btn.innerText = "Đang lưu...";

    try {
        if (accState.addMode === "single") {
            const email = document.getElementById("newAccEmail").value.trim();
            const password = document.getElementById("newAccPassword").value.trim();
            const app_password = document.getElementById("newAccAppPassword").value.trim();

            if (!email || !password) {
                alert("Vui lòng nhập đầy đủ Email và Mật khẩu!");
                return;
            }

            const res = await fetch("/api/accounts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password, app_password })
            });
            const data = await res.json();
            if (data.success) {
                closeAddAccountModal();
                alert(`✅ ${data.message}`);
                await loadAccountsManager(accState.page);
            } else {
                alert(`❌ Lỗi: ${data.message}`);
            }
        } else {
            const raw = document.getElementById("bulkAccTextarea").value;
            const accounts = parseBulkAccountsText(raw);
            if (accounts.length === 0) {
                alert("Không tìm thấy dòng tài khoản hợp lệ nào! (Định dạng: email,password hoặc email|password)");
                return;
            }

            const res = await fetch("/api/accounts/bulk", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ accounts })
            });
            const data = await res.json();
            if (data.success) {
                closeAddAccountModal();
                alert(`✅ ${data.message}`);
                await loadAccountsManager(1);
            } else {
                alert(`❌ Lỗi: ${data.message}`);
            }
        }
    } catch (e) {
        alert(`❌ Lỗi kết nối: ${e.message}`);
    } finally {
        btn.disabled = false;
        btn.innerText = oldText;
    }
}

// --- SỬA TÀI KHOẢN ---
function openEditAccountModal(acc) {
    document.getElementById("editAccOriginalEmail").value = acc.email;
    document.getElementById("editAccEmail").value = acc.email;
    document.getElementById("editAccPassword").value = acc.password || "";
    document.getElementById("editAccAppPassword").value = acc.app_password || "";
    document.getElementById("editAccountModal").classList.remove("hidden");
    document.getElementById("editAccEmail").focus();
}

function closeEditAccountModal() {
    document.getElementById("editAccountModal").classList.add("hidden");
}

async function submitEditAccount() {
    const originalEmail = document.getElementById("editAccOriginalEmail").value;
    const email = document.getElementById("editAccEmail").value.trim();
    const password = document.getElementById("editAccPassword").value.trim();
    const app_password = document.getElementById("editAccAppPassword").value.trim();

    if (!email || !password) {
        return alert("Email và Mật khẩu không được để trống!");
    }

    try {
        const res = await fetch("/api/accounts", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ originalEmail, email, password, app_password })
        });
        const data = await res.json();
        if (data.success) {
            if (originalEmail !== email && accState.selectedEmails.has(originalEmail)) {
                accState.selectedEmails.delete(originalEmail);
                accState.selectedEmails.add(email);
            }
            closeEditAccountModal();
            alert(`✅ ${data.message}`);
            await loadAccountsManager(accState.page);
        } else {
            alert(`❌ Lỗi: ${data.message}`);
        }
    } catch (e) {
        alert(`❌ Lỗi kết nối: ${e.message}`);
    }
}

// --- RESET TÀI KHOẢN ĐÃ DÙNG HÔM NAY ---
async function resetUsedFromManager() {
    if (!confirm("Bạn có chắc muốn reset toàn bộ tài khoản đã dùng hôm nay về trạng thái Sẵn sàng?\n(Hệ thống sẽ tự động backup lịch sử trước khi reset)")) {
        return;
    }
    try {
        const res = await fetch("/api/clear-used-accounts", { method: "POST" });
        const data = await res.json();
        if (data.success) {
            alert(`✅ ${data.message}`);
            await loadAccountsManager(accState.page);
        } else {
            alert(`❌ Lỗi: ${data.message}`);
        }
    } catch (e) {
        alert(`❌ Lỗi kết nối: ${e.message}`);
    }
}

