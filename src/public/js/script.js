// Khởi tạo socket
const socket = io();

// Các biến toàn cục
let currentFilesList = [];
let currentProjectPath = null;
let currentEditingFile = null;
let manualSelectedAccounts = []; // Lưu danh sách email đã chọn thủ công
let isNewSplit = false; // biến phân biệt Cắt Mới hay Load Cũ
let scanResults = []; // Biến lưu trữ kết quả scan
let targetReportFile = null; // Lưu tên file đang được chọn để đổi acc
let mergeFilesData = []; // Biến lưu danh sách file để nối
let GLOBAL_AUTO_CUT_ENABLED = true; // Biến lưu trạng thái Auto Cut

// --- CÁC HÀM UI / INTERFACE ---

// 1. Hàm chọn nhanh theo số lượng
function applyAutoSelect() {
    const num = parseInt(document.getElementById('autoSelectNum').value) || 0;
    if (num <= 0) return;

    // Lấy tất cả checkbox chưa bị disable (tức là acc chưa dùng)
    const checkboxes = document.querySelectorAll('.acc-select-cb:not([disabled])');
    
    // Reset trước
    checkboxes.forEach(cb => cb.checked = false);

    // Duyệt và tick chọn đủ số lượng
    let count = 0;
    for (let i = 0; i < checkboxes.length; i++) {
        if (count >= num) break;
        checkboxes[i].checked = true;
        count++;
    }
    
    // Cập nhật số hiển thị
    updateModalCount();
}

// 2. Hàm update số lượng đang chọn trong modal
function updateModalCount() {
    const count = document.querySelectorAll('.acc-select-cb:checked').length;
    document.getElementById('modalSelectedCount').innerText = count;
}

async function openSelectAccModal() {
    const res = await fetch('/api/account-stats'); 
    const data = await res.json();
    
    if(!data.details) return alert("Cần cập nhật Server để lấy danh sách chi tiết!");

    // Tính toán số acc khả dụng (Available)
    const availableCount = data.details.filter(acc => !data.usedList.includes(acc.email)).length;

    const c = document.getElementById('accListContainer');
    c.innerHTML = "";
    
    data.details.forEach(acc => {
        const isUsed = data.usedList.includes(acc.email);
        const div = document.createElement('div');
        const isPreSelected = manualSelectedAccounts.includes(acc.email);
        div.className = `flex items-center p-2 rounded border ${isUsed ? 'border-red-900 bg-red-900 bg-opacity-10 opacity-60' : 'border-gray-700 bg-gray-800 hover:bg-gray-700'}`;
        
        div.innerHTML = `
            <input type="checkbox" class="acc-select-cb w-4 h-4 mr-2 cursor-pointer" 
                value="${acc.email}" 
                ${isUsed ? 'disabled' : ''} 
                ${isPreSelected ? 'checked' : ''}
                onchange="updateModalCount()"> 
            
            <div class="overflow-hidden cursor-pointer" onclick="this.previousElementSibling.click()">
                <div class="text-xs font-bold ${isUsed ? 'text-red-500 line-through' : 'text-green-400'}">${acc.email}</div>
                <div class="text-[10px] text-gray-500">${isUsed ? 'Đã dùng hôm nay' : 'Sẵn sàng'}</div>
            </div>
        `;
        c.appendChild(div);
    });
    
    updateModalCount(); 
    document.getElementById('selectAccModal').classList.remove('hidden');

    // --- [MỚI] LOGIC AUTO-FILL & CẢNH BÁO ---
    const inputNum = document.getElementById('autoSelectNum');

    // Xóa cảnh báo cũ nếu có (Tránh bị duplicate mỗi lần mở)
    const oldWarning = document.getElementById('accWarningText');
    if(oldWarning) oldWarning.remove();

    if (isNewSplit && currentFilesList.length > 0) {
        // CASE: Cắt mới -> Tự điền số lượng
        inputNum.value = currentFilesList.length;

        // CASE 3: Kiểm tra thiếu acc
        if (currentFilesList.length > availableCount) {
            const missingCount = currentFilesList.length - availableCount;
            
            // Tạo element cảnh báo
            const warningSpan = document.createElement('span');
            warningSpan.id = "accWarningText";
            warningSpan.className = "text-[10px] text-red-500 font-bold ml-2 animate-pulse";
            warningSpan.innerText = `⚠️ Thiếu Acc (${missingCount} acc)`;
            
            // Chèn vào sau nút "Áp dụng"
            // Tìm nút áp dụng (là button kế tiếp của inputNum)
            const applyBtn = inputNum.nextElementSibling; 
            if(applyBtn && applyBtn.parentNode) {
                applyBtn.parentNode.insertBefore(warningSpan, applyBtn.nextSibling);
            }
        }
    } else {
        // CASE: Load cũ -> Để trống (hoặc reset về rỗng)
        inputNum.value = "";
    }

    inputNum.focus();
}

function selectAllAccs(checked) {
    document.querySelectorAll('.acc-select-cb:not([disabled])').forEach(cb => cb.checked = checked);
    updateModalCount();
}

// --- 3. SỬA HÀM CONFIRM ĐỂ XỬ LÝ LOGIC LƯU ---
// Tìm hàm confirmSelectedAccs cũ và thay thế bằng hàm này
function confirmSelectedAccs() {
    const selected = [];
    document.querySelectorAll('.acc-select-cb:checked').forEach(cb => selected.push(cb.value));

    // CASE A: Đang ở chế độ sửa Report (targetReportFile có giá trị)
    if (targetReportFile) {
        if (selected.length === 0) return alert("Vui lòng chọn 1 tài khoản!");
        if (selected.length > 1) return alert("Chỉ được chọn 1 tài khoản thôi!");

        const newEmail = selected[0];
        
        // Gọi API cập nhật
        fetch('/api/update-report-email', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                projectPath: currentProjectPath,
                fileName: targetReportFile,
                newEmail: newEmail
            })
        })
        .then(res => res.json())
        .then(async data => {
            if (data.success) {
                // 1. Đóng modal chọn acc
                document.getElementById('selectAccModal').classList.add('hidden');
                
                // 2. Reset giao diện Modal về mặc định
                resetSelectAccModalUI();
                
                // 3. [MỚI] RELOAD LẠI PROJECT CHÍNH (Cập nhật màn hình chính)
                // Lấy tên folder đang hiển thị trên UI
                const currentFolder = document.getElementById('currentProject').innerText;
                if (currentFolder && currentFolder !== '---') {
                    console.log("♻️ Đang reload lại project để cập nhật Email mới...");
                    await openProject(currentFolder); // Hàm này đã có sẵn logic load lại file list và bảng tác vụ
                }

                // 4. Reload lại bảng Report (để người dùng thấy thay đổi trong modal luôn)
                openReportModal();
            } else {
                alert("Lỗi: " + data.message);
            }
        });
        return; // Kết thúc, không chạy logic gán acc chạy tool
    }

    // CASE B: Chế độ chạy Tool bình thường (Giữ nguyên code cũ)
    manualSelectedAccounts = selected;
    if(manualSelectedAccounts.length > 0) {
        document.getElementById('selectedAccInfo').classList.remove('hidden');
        document.getElementById('countSelectedAcc').innerText = manualSelectedAccounts.length;
    } else {
        document.getElementById('selectedAccInfo').classList.add('hidden');
    }
    document.getElementById('selectAccModal').classList.add('hidden');
}

// Hàm phụ để reset UI modal về bình thường sau khi dùng xong
function resetSelectAccModalUI() {
    targetReportFile = null;
    document.querySelector('#selectAccModal h3').innerHTML = `✅ Chọn Tài Khoản`;
    document.getElementById('autoSelectNum').parentElement.classList.remove('hidden');
    
    // Reset behavior checkbox về mặc định (cho phép chọn nhiều)
    document.querySelectorAll('.acc-select-cb').forEach(cb => {
        cb.onchange = function() { updateModalCount(); }; 
    });
}

// 1. Đếm từ
function updateWordCount() {
    const text = document.getElementById('mainEditor').value;
    
    // Format số có dấu chấm (ví dụ: 1.000) cho dễ nhìn
    const charLen = text.length;
    const wordLen = text.trim() === '' ? 0 : text.trim().split(/\s+/).length;

    document.getElementById('charCount').innerText = charLen.toLocaleString('vi-VN');
    
    // Kiểm tra xem element wordCount có tồn tại không trước khi gán (tránh lỗi nếu HTML chưa cập nhật kịp)
    const wordEl = document.getElementById('wordCount');
    if(wordEl) wordEl.innerText = wordLen.toLocaleString('vi-VN');
}

// 2. Mở thư mục
async function openCurrentFolder() {
    if (!currentProjectPath) return alert("Chưa có project nào!");
    await fetch('/api/open-folder', { 
        method: 'POST', 
        headers: {'Content-Type': 'application/json'}, 
        body: JSON.stringify({ path: currentProjectPath }) 
    });
}

// 3. Quản lý Acc
async function clearUsedAccs() {
    const isConfirmed = confirm("⚠️ CẢNH BÁO: \n\nBạn có chắc chắn muốn XÓA danh sách Acc đã dùng?\n\nHệ thống sẽ tự động BACKUP lại danh sách cũ trước khi xóa để bạn có thể khôi phục nếu cần.");
    
    if (!isConfirmed) return;

    try {
        const res = await fetch('/api/clear-used-accounts', { method: 'POST' });
        const data = await res.json();
        
        if(data.success) {
            alert(data.message + "\n(Đã lưu file backup thành công)");
            // Refresh lại modal chọn acc để thấy acc xanh trở lại
            openSelectAccModal(); 
        } else {
            alert("Lỗi: " + data.message);
        }
    } catch(e) {
        alert("Lỗi kết nối server: " + e.message);
    }
}

// 4. Server Logs & Navigation
let allProjectsCache = [];

const VIEW_TITLES = {
    workspace: "Chuyển giọng (Workspace)",
    accounts: "Quản lý tài khoản Vbee",
    merge: "Nối file MP3",
    projects: "Danh sách Project cũ",
    logs: "Nhật ký hệ thống"
};

function switchMainView(viewName) {
    const views = ["workspace", "accounts", "merge", "projects", "logs"];
    views.forEach((v) => {
        const el = document.getElementById(`view-${v}`);
        const nav = document.getElementById(`nav-${v}`);
        if (el) {
            if (v === viewName) el.classList.remove("hidden");
            else el.classList.add("hidden");
        }
        if (nav) {
            if (v === viewName) nav.classList.add("active");
            else nav.classList.remove("active");
        }
    });

    const titleEl = document.getElementById("pageTitle");
    if (titleEl) titleEl.innerText = VIEW_TITLES[viewName] || "Tool Vbee Pro";

    if (viewName === "accounts" && typeof loadAccountsManager === "function") {
        loadAccountsManager();
    } else if (viewName === "projects") {
        loadProjectsView();
    } else if (viewName === "logs") {
        loadServerLogs();
    } else if (viewName === "merge") {
        initMergeView();
    }
}

async function loadProjectsView() {
    const container = document.getElementById("projectListPage");
    if (!container) return;
    container.innerHTML = `<div class="col-span-full text-center text-slate-500 py-10 text-xs">⏳ Đang tải danh sách Project...</div>`;
    try {
        const res = await fetch("/api/projects");
        allProjectsCache = await res.json();
        renderProjectsView(allProjectsCache);
    } catch (e) {
        container.innerHTML = `<div class="col-span-full text-center text-rose-400 py-10 text-xs">Lỗi tải project: ${e.message}</div>`;
    }
}

function filterProjectsView() {
    const q = (document.getElementById("projectSearchInput")?.value || "").trim().toLowerCase();
    const filtered = q ? allProjectsCache.filter(p => p.toLowerCase().includes(q)) : allProjectsCache;
    renderProjectsView(filtered);
}

function renderProjectsView(projects) {
    const container = document.getElementById("projectListPage");
    if (!container) return;
    if (!projects || projects.length === 0) {
        container.innerHTML = `<div class="col-span-full text-center text-slate-500 py-12 text-xs">Chưa có Project nào.</div>`;
        return;
    }
    container.innerHTML = "";
    projects.forEach((p) => {
        const card = document.createElement("div");
        card.className = "bg-slate-950/70 border border-slate-800 hover:border-blue-500/50 rounded-lg p-3.5 flex items-center justify-between gap-3 transition group";
        card.innerHTML = `
            <div class="min-w-0 flex-1">
                <div class="font-mono text-xs font-semibold text-slate-200 truncate group-hover:text-blue-400 transition" title="${p}">📂 ${p}</div>
                <div class="text-[11px] text-slate-500 mt-1">Nhấn để mở vào màn hình chạy</div>
            </div>
            <button type="button" class="shrink-0 px-3 py-1.5 rounded-lg bg-slate-800 group-hover:bg-blue-600 text-slate-200 group-hover:text-white text-xs font-medium transition">Mở</button>
        `;
        card.onclick = () => openProject(p);
        container.appendChild(card);
    });
}

async function initMergeView() {
    const select = document.getElementById("mergeProjectSelect");
    if (!select) return;
    try {
        const res = await fetch("/api/projects");
        const projects = await res.json();
        const currentFolder = document.getElementById("currentProject")?.innerText;

        select.innerHTML = `<option value="">-- Chọn Project --</option>`;
        projects.forEach((p) => {
            const opt = document.createElement("option");
            opt.value = p;
            opt.textContent = p;
            if (p === currentFolder) opt.selected = true;
            select.appendChild(opt);
        });

        if (currentProjectPath) {
            loadProjectMp3s();
        } else if (select.value) {
            onMergeProjectSelectChange();
        }
    } catch {}
}

async function onMergeProjectSelectChange() {
    const select = document.getElementById("mergeProjectSelect");
    const folderName = select?.value;
    if (!folderName) return;

    const res = await fetch("/api/load-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderName })
    });
    const data = await res.json();
    if (data.success) {
        currentProjectPath = data.projectPath;
        currentFilesList = data.filesList;
        document.getElementById("currentProject").innerText = data.folderName;
        loadProjectMp3s();
    }
}

function openServerLog() {
    switchMainView("logs");
}

function closeLogModal() {
    switchMainView("workspace");
}

async function loadServerLogs() {
    const c = document.getElementById('serverLogContainer');
    c.innerHTML = '<div class="text-center text-cyan-500 font-mono mt-10 animate-pulse text-xs">INITIALIZING DATA STREAM...</div>';
    
    try {
        const [resLogs, resReset] = await Promise.all([
            fetch('/api/server-logs').then(r => r.json()),
            fetch('/api/reset-history').then(r => r.json())
        ]);

        c.innerHTML = "";
        let delayCounter = 0; // Biến đếm để tạo hiệu ứng domino

        // 1. RENDER RESET HISTORY (Màu đỏ cảnh báo)
        if (resReset && resReset.length > 0) {
            const resetDetails = document.createElement('details');
            resetDetails.className = "mech-group border-red-900/30 bg-red-900/5 group";
            resetDetails.style.animationDelay = `${delayCounter++ * 0.05}s`; // Delay

            resetDetails.innerHTML = `
                <summary class="mech-summary text-red-400 group-open:bg-red-900/10">
                    <span class="font-bold flex items-center gap-2 text-xs">
                        <span class="text-base">♻️</span> SYSTEM RESET HISTORY
                    </span>
                    <span class="text-[9px] bg-red-900/40 px-2 py-0.5 rounded text-red-200 font-mono border border-red-500/30">${resReset.length} RECORDS</span>
                </summary>
                <div class="mech-detail max-h-40 overflow-auto mech-scroll">
                    ${resReset.map(r => `
                        <div class="mech-row border-red-900/10 hover:bg-red-900/10">
                            <span class="text-red-500 w-32 shrink-0 border-r border-red-900/20 pr-2">${r.time}</span>
                            <span class="text-red-300">Đã xóa <b>${r.count}</b> tài khoản</span>
                            <span class="text-gray-600 truncate ml-auto text-[9px] max-w-[200px] italic">${r.accounts.join(', ')}</span>
                        </div>
                    `).join('')}
                </div>
            `;
            c.appendChild(resetDetails);
        }

        // 2. RENDER PROJECT LOGS (Màu xanh công nghệ)
        const projectNames = Object.keys(resLogs).sort().reverse();
        
        if (projectNames.length === 0) {
            c.innerHTML += '<div class="text-slate-600 text-center italic p-10 font-mono text-xs">No active logs found in sector.</div>';
            return;
        }

        projectNames.forEach((proj, idx) => {
            const pLogs = resLogs[proj];
            const errCount = pLogs.filter(l => l.status === 'error').length;
            
            // Logic màu sắc: Có lỗi -> Amber (Vàng cam), Ok -> Cyan (Xanh)
            const themeColor = errCount > 0 ? "text-amber-400" : "text-cyan-300";
            const borderColor = errCount > 0 ? "border-amber-500/30" : "border-cyan-500/30";
            
            const details = document.createElement('details');
            details.open = idx === 0; // Mở sẵn project mới nhất
            details.className = `mech-group ${borderColor} group`;
            details.style.animationDelay = `${delayCounter++ * 0.05}s`; // Hiệu ứng xuất hiện lần lượt

            details.innerHTML = `
                <summary class="mech-summary ${themeColor} group-open:bg-cyan-900/5">
                    <div class="flex items-center gap-3">
                        <span class="font-mono font-bold text-xs tracking-wide">📂 ${proj}</span>
                    </div>
                    <div class="flex items-center gap-2 font-mono text-[10px]">
                        ${errCount > 0 ? `<span class="bg-amber-900/40 text-amber-200 px-1.5 py-0.5 rounded border border-amber-500/30 animate-pulse">⚠️ ${errCount} ERR</span>` : ''}
                        <span class="text-slate-500">[${pLogs.length} lines]</span>
                        <svg class="w-3 h-3 text-slate-600 transform group-open:rotate-180 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
                    </div>
                </summary>
                
                <div class="mech-detail max-h-60 overflow-auto mech-scroll">
                    ${pLogs.map(l => {
                        const isErr = l.status === 'error';
                        const timeColor = isErr ? 'text-red-500' : 'text-slate-500';
                        const msgColor = isErr ? 'text-red-300' : 'text-slate-400';
                        const statusBadge = isErr 
                            ? `<span class="text-[9px] font-bold bg-red-900/40 text-red-500 px-1 rounded border border-red-500/30">FAIL</span>` 
                            : `<span class="text-[9px] font-bold bg-green-900/20 text-green-500 px-1 rounded border border-green-500/20">OK</span>`;

                        return `<div class="mech-row">
                            <span class="${timeColor} w-20 shrink-0 font-mono border-r border-white/5 pr-2 opacity-70 text-[10px] pt-0.5">${l.time.split(' ')[1]}</span>
                            <div class="w-10 shrink-0 text-center">${statusBadge}</div>
                            <span class="text-cyan-600 w-48 shrink-0 truncate font-bold" title="${l.file}">${l.file}</span>
                            <span class="${msgColor} flex-1 break-all">${l.message}</span>
                            <span class="text-slate-600 text-[9px] shrink-0 border-l border-white/5 pl-2 w-28 truncate pt-0.5" title="${l.email}">${l.email}</span>
                        </div>`;
                    }).join('')}
                </div>
            `;
            c.appendChild(details);
        });

    } catch (err) {
        c.innerHTML = `<div class="text-red-500 text-center p-10 font-mono text-xs border border-red-500/30 bg-red-900/10">DATA STREAM CORRUPTED: ${err.message}</div>`;
    }
}

// --- UI STATES ---
function setRunningState(isRunning) {
    const btnRun = document.getElementById('btnRun');
    const btnStop = document.getElementById('btnStop');
    const btnRetry = document.getElementById('btnRetry');
    
    if (isRunning) {
        btnRun.innerText = "Running..."; 
        btnRun.classList.add('hidden'); 
        btnStop.classList.remove('hidden'); 
        
        document.getElementById('threadCount').disabled = true;
        btnRetry.disabled = true;
        document.getElementById('btnPause').classList.remove('hidden');
    } else {
        btnRun.innerText = "▶ CHẠY TẤT CẢ"; 
        btnRun.classList.remove('hidden'); 
        btnStop.classList.add('hidden'); 
        btnRun.disabled = false;
        
        document.getElementById('threadCount').disabled = false;
        updateRetryButton(); 
        document.getElementById('btnPause').classList.add('hidden');
        document.getElementById('btnResume').classList.add('hidden');
    }
}

function retrySelected() {
    const checkedBoxes = document.querySelectorAll('.task-checkbox:checked');
    if (checkedBoxes.length === 0) return;
    const filesToRetry = [];
    checkedBoxes.forEach(box => {
        const fileName = box.getAttribute('data-filename');
        const originalFile = currentFilesList.find(f => f.name === fileName);
        if (originalFile) filesToRetry.push(originalFile);
        box.checked = false; 
    });
    updateRetryButton(); 
    
    setRunningState(true);
    const threadCount = parseInt(document.getElementById('threadCount').value) || 1;
    const speedVal = parseFloat(document.getElementById('speedInput').value) || 1.15;
    socket.emit('retry_bot', { filesList: filesToRetry, projectPath: currentProjectPath, threads: threadCount, speed: speedVal });
}

function stopBot() {
    socket.emit('stop_bot'); 
    const btnStop = document.getElementById('btnStop');
    btnStop.innerText = "⏳ Đang dừng...";
    btnStop.disabled = true;
}

function pauseBot() {
    socket.emit('pause_bot');
    document.getElementById('btnPause').classList.add('hidden');
    document.getElementById('btnResume').classList.remove('hidden');
}

function resumeBot() {
    socket.emit('resume_bot');
    document.getElementById('btnResume').classList.add('hidden');
    document.getElementById('btnPause').classList.remove('hidden');
}

// --- RETRY LOGIC HELPER ---
function updateRetryButton() {
    const checkedBoxes = document.querySelectorAll('.task-checkbox:checked');
    const btnRetry = document.getElementById('btnRetry');
    document.getElementById('selectedCount').innerText = checkedBoxes.length;
    if (checkedBoxes.length > 0) {
        btnRetry.disabled = false; btnRetry.classList.remove('hidden');
    } else {
        btnRetry.disabled = true; btnRetry.classList.add('hidden');
    }
}

// --- PROJECT MANAGEMENT ---
async function loadProjectList() {
    const res = await fetch('/api/projects');
    const projects = await res.json();
    const list = document.getElementById('projectList');
    list.innerHTML = "";
    projects.forEach(p => {
        const div = document.createElement('div');
        div.className = "bg-gray-700 p-3 rounded cursor-pointer hover:bg-blue-600 text-xs text-gray-200 truncate mb-1";
        div.innerText = p;
        div.onclick = () => openProject(p);
        list.appendChild(div);
    });
    document.getElementById('projectModal').classList.remove('hidden');
}

async function openProject(folderName) {
    document.getElementById('projectModal').classList.add('hidden');
    const res = await fetch('/api/load-project', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ folderName }) });
    const data = await res.json();
    if (data.success) {
        currentFilesList = data.filesList; currentProjectPath = data.projectPath;

        isNewSplit = true; // Load cũ thì vẫn auto-fill

        document.getElementById('currentProject').innerText = data.folderName;
        renderFileList(currentFilesList);
        renderTableFromOldData(currentFilesList);
        
        const btnRun = document.getElementById('btnRun');
        btnRun.disabled = false; btnRun.innerText = "▶ CHẠY TẤT CẢ";
        btnRun.className = "flex-1 bg-blue-600 hover:bg-blue-500 text-white py-2.5 rounded-lg font-semibold text-xs shadow transition";
        
        updateStats();
        switchMainView('workspace');
    }
}

function renderTableFromOldData(files) {
    const tbody = document.getElementById('taskTableBody'); tbody.innerHTML = "";
    files.forEach((t, idx) => {
        const tr = document.createElement('tr');
        const safeName = t.name.replace(/[^a-zA-Z0-9]/g, '-');
        tr.id = `task-${safeName}`;
        let statusHtml = `<span class="bg-gray-600 text-white px-2 py-0.5 rounded text-[10px]">Pending</span>`;
        let rowClass = "hover:bg-gray-700 transition";
        let checkboxAttr = "";
        if (t.lastStatus === 'success') { statusHtml = `<span class="bg-green-600 text-white px-2 py-0.5 rounded text-[10px]">Success</span>`; rowClass += " bg-green-900 bg-opacity-20"; }
        else if (t.lastStatus === 'error') { statusHtml = `<span class="bg-red-600 text-white px-2 py-0.5 rounded text-[10px]">Failed</span>`; rowClass += " bg-red-900 bg-opacity-30"; checkboxAttr = "checked"; }
        
        tr.className = rowClass;
        tr.innerHTML = `
            <td class="p-2 border-b border-gray-700 text-center">${idx + 1}</td>
            <td class="p-2 border-b border-gray-700 font-bold text-blue-300 truncate max-w-[200px]" title="${t.name}">${t.name}</td>
            <td class="p-2 border-b border-gray-700 text-gray-400 font-mono text-[11px]">${t.assignedEmail || 'Chưa gán'}</td>
            <td class="p-2 border-b border-gray-700 status-cell w-24">${statusHtml}</td>
            <td class="p-2 border-b border-gray-700 msg-cell text-gray-500 italic text-xs truncate max-w-[150px]">${t.lastMsg || '-'}</td>
            <td class="p-2 border-b border-gray-700 text-center">
                <input type="checkbox" class="task-checkbox w-4 h-4 cursor-pointer" 
                    data-filename="${t.name}" onchange="updateRetryButton()" ${checkboxAttr}>
            </td>`;
        tbody.appendChild(tr);
    });
    updateRetryButton();
}

// --- UTILS: SPLIT, UPLOAD, EDIT ---
document.getElementById('fileInput').addEventListener('change', async (e) => { const file = e.target.files[0]; if(!file) return; const fd = new FormData(); fd.append("docxFile", file); try { const res = await fetch('/api/extract-text', { method: 'POST', body: fd }); const d = await res.json(); if(d.success) document.getElementById('mainEditor').value = d.text; updateWordCount();} catch {} });
function renderFileList(fs){ document.getElementById('fileCount').innerText=fs.length; const c=document.getElementById('fileListContainer'); c.innerHTML=""; fs.forEach(f=>{ const d=document.createElement('div'); d.className="bg-gray-700 p-2 rounded cursor-pointer hover:bg-gray-600 flex justify-between mb-1"; d.innerHTML=`<div class="truncate w-4/5"><div class="font-bold text-blue-300 text-[11px]">${f.name}</div><div class="text-[10px] text-gray-400 truncate">${f.contentPreview||''}</div></div><span>✏️</span>`; d.onclick=()=>openEditModal(f); c.appendChild(d); }); }
function openEditModal(f){ currentEditingFile=f; document.getElementById('modalFileName').innerText=f.name; document.getElementById('modalEditor').value=f.contentPreview; document.getElementById('editModal').classList.remove('hidden'); }
function closeModal(){ document.getElementById('editModal').classList.add('hidden'); }
async function saveFileContent(){ const nc=document.getElementById('modalEditor').value; await fetch('/api/update-subfile', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({filePath:currentEditingFile.path, newContent:nc})}); alert("Saved!"); closeModal(); }
async function updateStats(){ const r=await fetch('/api/account-stats'); const d=await r.json(); document.getElementById('statTotal').innerText=d.total; document.getElementById('statUsed').innerText=d.used; document.getElementById('statAvail').innerText=d.available; const badge=document.getElementById('navAccBadge'); if(badge) badge.innerText=d.available; }

async function handleSplit() {
  const txt = document.getElementById("mainEditor").value;
  if (txt.length < 10) return alert("Ngắn quá!");
  const btn = document.querySelector('button[onclick="handleSplit()"]');
  btn.innerText = "Running...";
  btn.disabled = true;
  try {
    const res = await fetch("/api/split-text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        textContent: txt,
        storyName: document.getElementById("fileInput").files[0]?.name,
      }),
    });
    const data = await res.json();
    if (data.success) {
      currentFilesList = data.filesList;
      currentProjectPath = data.projectPath;

      // Đánh dấu đây là lần cắt mới
      isNewSplit = true;

      document.getElementById("currentProject").innerText = data.folderName;
      renderFileList(currentFilesList);
      const btnRun = document.getElementById("btnRun");
      btnRun.disabled = false;
      btnRun.innerText = `▶ CHẠY NGAY (${currentFilesList.length})`;
      btnRun.className =
        "flex-1 bg-blue-600 hover:bg-blue-500 text-white py-2.5 rounded-lg font-semibold text-xs shadow transition animate-pulse";
      updateStats();
    }
  } catch (e) {
    alert(e.message);
  } finally {
    btn.innerText = "✂️ Tạo Project & Cắt";
    btn.disabled = false;
  }
}


// --- SOCKET HANDLERS ---
socket.on('init_tasks', (tasks) => {
    const tbody = document.getElementById('taskTableBody');
    const existingRows = tbody.querySelectorAll('tr[id^="task-"]');
    if (existingRows.length !== tasks.length && tasks.length > 0) tbody.innerHTML = "";
    else if (existingRows.length === 0) tbody.innerHTML = "";
    tasks.forEach((t, idx) => {
        const safeName = t.fileName.replace(/[^a-zA-Z0-9]/g, '-');
        const trId = `task-${safeName}`;
        let tr = document.getElementById(trId);
        const initialStatus = `<span class="bg-gray-600 text-white px-2 py-0.5 rounded text-[10px]">Pending</span>`;
        if (tr) {
            tr.children[2].innerText = t.account.email; tr.children[2].classList.add("text-yellow-200", "font-bold");
            tr.querySelector('.status-cell').innerHTML = initialStatus; tr.querySelector('.msg-cell').innerText = "-";
            tr.className = "hover:bg-gray-700 transition"; const cb = tr.querySelector('.task-checkbox'); if(cb){cb.checked=false; cb.disabled=true;}
        } else {
            tr = document.createElement('tr'); tr.id = trId; tr.className = "hover:bg-gray-700 transition";
            tr.innerHTML = `<td class="p-2 border-b border-gray-700 text-center">${idx + 1}</td><td class="p-2 border-b border-gray-700 font-bold text-blue-300 truncate max-w-[200px]" title="${t.fileName}">${t.fileName}</td><td class="p-2 border-b border-gray-700 text-gray-400 font-mono text-[11px]">${t.account.email}</td><td class="p-2 border-b border-gray-700 status-cell w-24">${initialStatus}</td><td class="p-2 border-b border-gray-700 msg-cell text-gray-500 italic text-xs truncate max-w-[150px]">-</td><td class="p-2 border-b border-gray-700 text-center"><input type="checkbox" class="task-checkbox w-4 h-4 cursor-pointer" data-filename="${t.fileName}" onchange="updateRetryButton()"></td>`;
            tbody.appendChild(tr);
        }
    });
});

socket.on('task_update', (d) => {
    const safeName = d.fileName.replace(/[^a-zA-Z0-9]/g, '-');
    const tr = document.getElementById(`task-${safeName}`); if(!tr) return;
    tr.querySelector('.msg-cell').innerText = d.message;
    tr.classList.remove('bg-red-900', 'bg-green-900', 'bg-yellow-900', 'bg-opacity-20', 'bg-opacity-30');
    const cb = tr.querySelector('.task-checkbox');
    if (d.status === 'processing') {
        tr.querySelector('.status-cell').innerHTML = `<span class="bg-yellow-600 text-white px-2 py-0.5 rounded text-[10px] blink">Running...</span>`;
        tr.classList.add('bg-gray-800'); if(cb) cb.disabled=true;
    } else if (d.status === 'success') {
        tr.querySelector('.status-cell').innerHTML = `<span class="bg-green-600 text-white px-2 py-0.5 rounded text-[10px]">Success</span>`;
        tr.classList.add('bg-green-900', 'bg-opacity-20'); if(cb) {cb.checked=false; cb.disabled=false;}
    } else if (d.status === 'error') {
        tr.querySelector('.status-cell').innerHTML = `<span class="bg-red-600 text-white px-2 py-0.5 rounded text-[10px]">Failed</span>`;
        tr.classList.add('bg-red-900', 'bg-opacity-30'); if(cb) {cb.checked=true; cb.disabled=false;} updateRetryButton();
    }
});

socket.on('log_message', (msg) => {
    const div = document.createElement('div'); div.className = "log-line text-gray-400";
    if (msg.includes('✅')) div.classList.add("text-green-400");
    if (msg.includes('❌') || msg.includes('⚠️')) div.classList.add("text-red-400");
    div.innerText = `> ${msg}`; const c = document.getElementById('logContent'); c.appendChild(div); c.scrollTop = c.scrollHeight;
});

// 🛑 Xử lý khi dừng/hoàn thành
socket.on('process_finished', async () => { 
    updateStats(); 
    setRunningState(false);
    
    // Hiện nút mở folder
    document.getElementById('finishActions').classList.remove('hidden');
    // Reset số Queue về 0 cho chắc
    const el = document.getElementById('statQueue');
    if(el) el.innerText = "0";

    // --- LOGIC BULK MỚI ---
    // Kiểm tra biến global từ file bulk.js
    if (typeof isBulkRunning !== 'undefined' && isBulkRunning) {
        console.log("🔄 [BULK] File hiện tại xong. Đánh dấu DONE và chạy tiếp...");
        
        // 1. Đánh dấu file đầu tiên trong queue là Done
        if (bulkQueue.length > 0) {
            const finishedFile = bulkQueue.shift(); // Lấy ra khỏi hàng đợi
            await updateFileStatusInDB(finishedFile.id, 'done');
            renderBulkList(); // Update UI
        }

        // 2. Chờ xíu rồi chạy tiếp file sau
        setTimeout(() => {
            processNextBulkFile();
        }, 3000); // Nghỉ 3s giữa các project

    } else {
        // Chạy đơn lẻ thì Alert như cũ
        alert("🎉 HOÀN TẤT TOÀN BỘ!\n(Đã tải xong & Xử lý sạch hàng đợi)");
    }
});

socket.on('process_stopped', () => {
    const div = document.createElement('div');
    div.className = "log-line text-yellow-400 font-bold";
    div.innerText = `> 🛑 ĐÃ DỪNG CHƯƠNG TRÌNH THEO YÊU CẦU.`;
    document.getElementById('logContent').appendChild(div);
    
    updateStats();
    setRunningState(false);
    
    // Reset nút Stop
    const btnStop = document.getElementById('btnStop');
    btnStop.innerText = "⏹ DỪNG";
    btnStop.disabled = false;
});

// Note: Biến activeStopSignal không được định nghĩa trong file này. 
// Nếu logic client cần truy cập nó, bạn cần khai báo nó ở đầu file (ví dụ: let activeStopSignal = { pause: false };)
// Đoạn dưới đây được giữ nguyên theo source cũ.
socket.on("pause_bot", () => {
    try {
        if(typeof activeStopSignal !== 'undefined') activeStopSignal.pause = true; 
    } catch(e) { console.warn("Missing activeStopSignal variable"); }
    socket.emit("log_message", "⏸ Đã nhận lệnh TẠM DỪNG. Bot sẽ dừng sau tác vụ hiện tại.");
});

socket.on("resume_bot", () => {
    try {
        if(typeof activeStopSignal !== 'undefined') activeStopSignal.pause = false; 
    } catch(e) { console.warn("Missing activeStopSignal variable"); }
    socket.emit("log_message", "▶ Đã nhận lệnh TIẾP TỤC.");
});

// Thêm listener mới
socket.on("refresh_stats", () => {
    // 1. Cập nhật thống kê số lượng
    updateStats();
    if (typeof loadAccountsManager === 'function' && !document.getElementById('view-accounts')?.classList.contains('hidden')) {
        loadAccountsManager();
    } 
    // 2. Reset UI chọn Acc (Bỏ acc đỏ, load lại list)
    openSelectAccModal(); // Mở ngầm để render lại hoặc gọi hàm fetch lại data
    
    // Hoặc cách đơn giản nhất: Xóa class acc đỏ ngay trên UI hiện tại
    const disabledAccs = document.querySelectorAll('.acc-select-cb[disabled]');
    disabledAccs.forEach(cb => {
        cb.disabled = false;
        // Tìm element cha để xóa style gạch ngang/màu đỏ
        const parent = cb.closest('div'); 
        if(parent) {
            parent.className = "flex items-center p-2 rounded border border-gray-700 bg-gray-800 hover:bg-gray-700"; // Reset về class mặc định [cite: 251]
            const textDiv = parent.querySelector('.text-xs.font-bold');
            if(textDiv) {
                textDiv.className = "text-xs font-bold text-green-400"; // Xanh trở lại [cite: 253]
            }
            const statusDiv = parent.querySelector('.text-[10px]');
            if(statusDiv) statusDiv.innerText = "Sẵn sàng";
        }
    });

    alert("♻️ Hệ thống đã sang ngày mới. Tài khoản đã được Reset!");
});

socket.on("time_warning_confirmed", () => {
    const confirmRun = confirm("⚠️ CẢNH BÁO: Đã quá 23:30. \nHệ thống sẽ TỰ ĐỘNG DỪNG lúc 23:58 để bảo toàn tài khoản.\n\nBạn có chắc chắn muốn chạy không?");
    if(confirmRun) executeStartBot(); // Hàm chạy thật tách ra
});

socket.on("start_allowed", () => {
    executeStartBot();
});

socket.on("force_stop_warning", (data) => {
    alert(`⛔ ${data.message}`);
    setRunningState(false);
});

// Hàm chạy bot thực sự (tách từ runBot cũ)
function executeStartBot() {
    setRunningState(true);

    // ✅ [MỚI] CHỐT TRẠNG THÁI CHECKBOX 1 LẦN DUY NHẤT KHI BẮT ĐẦU CHẠY
    // Socket sẽ dùng biến này suốt quá trình chạy, không cần queryDOM nữa    
    console.log("⚙️ Chế độ Auto Cut:", GLOBAL_AUTO_CUT_ENABLED ? "BẬT (ON)" : "TẮT (OFF)");

    // ... (Code lấy param cũ từ runBot bỏ vào đây) [cite: 294-295]
    const threadCount = parseInt(document.getElementById('threadCount').value) || 1;
    const speedVal = parseFloat(document.getElementById('speedInput').value) || 1.15;
    socket.emit('start_bot', { 
        filesList: currentFilesList, 
        projectPath: currentProjectPath, 
        threads: threadCount,
        speed: speedVal,
        specificAccounts: manualSelectedAccounts
    });
}

// --- BUTTON ACTIONS ---
function runBot() {
    // Gọi server check giờ trước khi chạy thật
    socket.emit("check_time_warning");
}

// --- NEW AUTO CUT LOGIC ---

async function openAutoCutModal() {
    if (!currentProjectPath) return alert("Chưa có project!");
    
    document.getElementById('cutModal').classList.remove('hidden');
    // Ẩn màn hình Start cũ, hiện luôn màn hình Result (Option B)
    document.getElementById('cutStartScreen').classList.add('hidden');
    document.getElementById('cutResultScreen').classList.remove('hidden');
    document.getElementById('cutFooter').classList.remove('hidden');

    // Load dữ liệu
    await refreshScanTable();
}

// 2. Hàm lấy dữ liệu mới nhất
async function refreshScanTable() {
    const tbody = document.getElementById('cutTableBody');
    tbody.innerHTML = '<tr><td colspan="4" class="text-center p-4 text-gray-500">⏳ Đang tải danh sách...</td></tr>';

    try {
        const res = await fetch('/api/get-scan-status', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ projectPath: currentProjectPath })
        });
        const data = await res.json();
        
        if (data.success) {
            scanResults = data.data; // Cập nhật biến toàn cục
            renderCutTable(scanResults);
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center p-4 text-red-500">Lỗi: ${e.message}</td></tr>`;
    }
}

async function runScanWatermark() {
    if (!currentProjectPath) return alert("Chưa có project!");
    
    const btn = document.querySelector('button[onclick="runScanWatermark()"]');
    const status = document.getElementById('scanStatus');
    
    btn.disabled = true; btn.classList.add('opacity-50');
    status.classList.remove('hidden');

    try {
        const res = await fetch('/api/scan-watermarks', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ projectPath: currentProjectPath })
        });
        const data = await res.json();
        
        if (data.success) {
            scanResults = data.data; // Lưu data
            renderCutTable(scanResults);
            
            // Chuyển view
            document.getElementById('cutStartScreen').classList.add('hidden');
            document.getElementById('cutResultScreen').classList.remove('hidden');
            document.getElementById('cutFooter').classList.remove('hidden');
        } else {
            alert("Lỗi quét: " + data.message);
        }
    } catch (e) {
        alert("Lỗi kết nối: " + e.message);
    } finally {
        btn.disabled = false; btn.classList.remove('opacity-50');
        status.classList.add('hidden');
    }
}

let HIGHLIGHT_KEYWORDS = [];

async function fetchKeywords() {
    try {
        const res = await fetch('/api/get-keywords');
        const data = await res.json();
        if (Array.isArray(data)) {
            HIGHLIGHT_KEYWORDS = data;
            console.log("Đã tải keywords:", HIGHLIGHT_KEYWORDS);
        }
    } catch (e) {
        console.error("Lỗi tải keywords:", e);
        // Fallback tạm thời nếu lỗi mạng
        HIGHLIGHT_KEYWORDS = ["vb chấm vn", "vbee"]; 
    }
}

fetchKeywords();

// 3. Render Bảng (Logic hiển thị mới)
function renderCutTable(items) {
    const tbody = document.getElementById('cutTableBody');
    tbody.innerHTML = "";
    // Thống kê
    const pendingCount = items.filter(i => i.status === 'pending').length;
    const detectedCount = items.filter(i => i.isSuspected).length;
    document.getElementById('scanCountInfo').innerHTML = 
        `Tổng: ${items.length} | ⚠️ Detected: ${detectedCount} | ⏳ Pending: ${pendingCount}`;

    // Sắp xếp: Running > Pending > Detected > Clean
    items.sort((a, b) => {
        const score = (status, isSus) => {
            if (status === 'running') return 4;
            if (status === 'pending') return 3;
            if (isSus) return 2;
            return 1;
        };
        return score(b.status, b.isSuspected) - score(a.status, a.isSuspected);
    });

    items.forEach((item, idx) => {
        const tr = document.createElement('tr');
        tr.id = `scan-row-${item.fileName.replace(/[^a-zA-Z0-9]/g, '-')}`; // ID để update socket
        
        // Style cho từng trạng thái
        let bgClass = "hover:bg-gray-800";
        let statusBadge = "";
        let checkBox = "";

        if (item.status === 'pending') {
            bgClass = "bg-gray-800/50 text-gray-500";
            statusBadge = `<span class="text-[9px] bg-gray-700 text-gray-300 px-1 rounded">PENDING</span>`;
            checkBox = `<input type="checkbox" class="cut-checkbox w-4 h-4 cursor-pointer" value="${idx}">`; // Cho phép chọn để scan
        } 
        else if (item.status === 'running') {
            bgClass = "bg-yellow-900/20";
            statusBadge = `<span class="text-[9px] bg-yellow-600 text-white px-1 rounded animate-pulse">SCANNING...</span>`;
            checkBox = `<div class="loader-tiny"></div>`; 
        }
        else if (item.isSuspected) {
            bgClass = "bg-red-900/20 hover:bg-red-900/30";
            statusBadge = `<span class="text-[9px] bg-red-600 text-white px-1 rounded animate-pulse">DETECTED</span>`;
            checkBox = `<input type="checkbox" class="cut-checkbox w-4 h-4 cursor-pointer" value="${idx}" checked>`; // Auto check detect
        }
        else { // CLEAN
            bgClass = "opacity-60 hover:opacity-100 transition"; // Làm mờ file sạch
            statusBadge = `<span class="text-[9px] bg-green-700 text-white px-1 rounded">CLEAN</span>`;
            checkBox = `<input type="checkbox" class="cut-checkbox w-4 h-4 cursor-pointer" value="${idx}">`;
        }

        tr.className = `${bgClass} transition border-b border-gray-800/50`;

        // Highlight keyword
        let contentHtml = item.fullText || "";
        if (item.isSuspected && HIGHLIGHT_KEYWORDS.length > 0) {
            HIGHLIGHT_KEYWORDS.forEach(kw => {
                const reg = new RegExp(`(${kw})`, 'gi');
                contentHtml = contentHtml.replace(reg, '<span class="bg-red-600 text-white px-0.5 rounded">$1</span>');
            });
        } else if (item.status === 'pending') {
            contentHtml = "(Chưa quét nội dung)";
        }

        tr.innerHTML = `
            <td class="p-2 text-center align-top pt-3 w-10">
                ${checkBox}
            </td>
            <td class="p-2 align-top pt-3">
                <div class="font-mono text-[11px] text-blue-300 break-all font-bold mb-1" title="${item.fileName}">
                    ${item.fileName}
                </div>
                ${statusBadge}
            </td>
            <td class="p-2 font-mono text-yellow-500 font-bold align-top pt-3 text-center w-20">
                ${(item.timeStr && item.timeStr !== "N/A") ? item.timeStr.split('-->')[0].trim() : '--:--'}
            </td>
            <td class="p-2 align-top">
                <div class="text-[10px] text-gray-400 bg-black/30 p-2 rounded border border-gray-800 h-20 overflow-y-auto custom-scrollbar whitespace-pre-wrap leading-relaxed">
                    ${contentHtml}
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// 4. Hàm kích hoạt Scan (Cho nút "Scan bổ sung")
async function runScanSelected() {
    const checkedBoxes = document.querySelectorAll('.cut-checkbox:checked');
    if (checkedBoxes.length === 0) return alert("Chưa chọn file nào!");

    const filesToScan = [];
    checkedBoxes.forEach(cb => {
        const idx = parseInt(cb.value);
        // Chỉ lấy những file status != 'done' (hoặc muốn rescan cũng được)
        const item = scanResults[idx];
        if (item) filesToScan.push(item.filePath);
    });

    if (filesToScan.length === 0) return;

    // UI Feedback
    const btn = document.getElementById('btnScanSelected');
    btn.disabled = true; btn.innerText = "⏳ Đang đẩy vào Queue...";

    try {
        const res = await fetch('/api/trigger-scan-manual', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ files: filesToScan })
        });
        const data = await res.json();
        alert(data.message);
        
        // Update UI ngay lập tức: Chuyển status các file đã chọn thành "running"
        filesToScan.forEach(path => {
            const found = scanResults.find(r => r.filePath === path);
            if(found) found.status = 'running';
        });
        renderCutTable(scanResults);

    } catch(e) { alert(e.message); }
    finally {
        btn.disabled = false; btn.innerText = "🚀 Scan Bổ Sung";
    }
}

// 5. Update Socket Listeners (Realtime)
socket.on('scan_status', (res) => {
    // Sự kiện này bắn ra khi bắt đầu chạy 1 file
    const idx = scanResults.findIndex(r => r.fileName === res.fileName);
    if (idx !== -1) {
        scanResults[idx].status = 'running';
        // Render lại bảng (hoặc tối ưu hơn là chỉ update dòng đó, nhưng render lại cho chắc ăn logic sort)
        if (!document.getElementById('cutModal').classList.contains('hidden')) renderCutTable(scanResults);
    } else {
        // Trường hợp file mới tải về, chưa có trong list -> Thêm mới
        scanResults.unshift({
            fileName: res.fileName,
            status: 'running',
            isSuspected: false,
            fullText: "Đang phân tích..."
        });
        if (!document.getElementById('cutModal').classList.contains('hidden')) renderCutTable(scanResults);
    }
});

function toggleAllCut(source) {
    document.querySelectorAll('.cut-checkbox').forEach(cb => cb.checked = source.checked);
}

async function executeCutAction() {
    // 1. Lấy danh sách file được tick
    const checkedBoxes = document.querySelectorAll('.cut-checkbox:checked');
    if (checkedBoxes.length === 0) return alert("Bạn chưa chọn file nào để cắt!");

    const filesToCut = [];
    checkedBoxes.forEach(cb => {
        const idx = parseInt(cb.value);
        filesToCut.push(scanResults[idx]); // Lấy object từ mảng gốc
    });

    if (!confirm(`Bạn chắc chắn muốn cắt ${filesToCut.length} file đã chọn?\n\nFile gốc sẽ bị ghi đè!`)) return;

    // 2. Gửi API
    const btn = document.querySelector('button[onclick="executeCutAction()"]');
    const orgText = btn.innerText;
    btn.innerText = "⏳ Đang cắt..."; btn.disabled = true;

    try {
        const res = await fetch('/api/execute-cut', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ filesToCut })
        });
        const data = await res.json();
        
        if (data.success) {
            alert(`✅ ${data.message}`);
            // Đóng modal
            document.getElementById('cutModal').classList.add('hidden');
            
            // Log ra màn hình chính
            const logContent = document.getElementById('logContent');
            const div = document.createElement('div');
            div.className = "log-line text-green-400";
            div.innerText = `> ✂️ Đã cắt xong ${filesToCut.length} file.`;
            logContent.appendChild(div);
        } else {
            alert("❌ Có lỗi: " + data.message);
        }
    } catch (e) {
        alert("Lỗi mạng: " + e.message);
    } finally {
        btn.innerText = orgText; btn.disabled = false;
    }
}

// --- NEW FUNCTION: MANUAL CHECK STATUS ---
async function handleCheckStatus() {
    if (!currentProjectPath) return alert("Chưa chọn Project nào!");

    const btn = document.querySelector('button[onclick="handleCheckStatus()"]');
    const originalText = btn.innerHTML;
    
    // 1. Hiệu ứng Loading
    btn.innerHTML = "⏳ Checking...";
    btn.disabled = true;

    try {
        // 2. Gọi API Check
        const res = await fetch('/api/check-status', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ projectPath: currentProjectPath })
        });
        const data = await res.json();

        if (data.success) {
            // 3. Thông báo kết quả
            console.log(data.message);
            
            // 4. QUAN TRỌNG: Reload lại Project để bảng cập nhật màu xanh/đỏ từ report mới
            // Lấy tên folder từ currentProjectPath (VD: projects/2025...) -> 2025...
            const folderName = document.getElementById('currentProject').innerText;
            if (folderName && folderName !== '---') {
                await openProject(folderName); // Hàm này đã có sẵn trong script.js
            }
            
            alert(`✅ Kiểm tra hoàn tất!\n- Số file thiếu: ${data.missingCount}\n(Bảng trạng thái đã được cập nhật)`);

        } else {
            alert("❌ Lỗi: " + data.message);
        }
    } catch (e) {
        alert("Lỗi kết nối: " + e.message);
    } finally {
        // 5. Reset nút
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

// [CASE 1] Hàm update limit
async function updateAiLimit() {
    const val = document.getElementById('aiWorkerLimit').value;
    await fetch('/api/set-worker-limit', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ limit: val })
    });
}

// [CASE 2 & 3] LẮNG NGHE KẾT QUẢ SCAN TỪ SERVER
socket.on('scan_update', async (res) => {
    if (res.success) {
        // 1. Cập nhật data vào biến nhớ
        const idx = scanResults.findIndex(r => r.fileName === res.data.fileName);
        if (idx !== -1) scanResults[idx] = res.data;
        else scanResults.push(res.data);

        // 2. Render bảng nếu Modal đang mở
        if (!document.getElementById('cutModal').classList.contains('hidden')) {
             document.getElementById('cutResultScreen').classList.remove('hidden');
             renderCutTable(scanResults);
        }

        // 3. Log Scan ra màn hình chính
        const logC = document.getElementById('logContent');
        const div = document.createElement('div');
        div.className = "log-line text-pink-400";
        div.innerText = `> 🕵️‍♀️ Scan xong: ${res.data.fileName} ${res.data.hasWatermark ? '(CÓ WM)' : '(Sạch)'}`;
        logC.appendChild(div);
        logC.scrollTop = logC.scrollHeight;

        // =================================================================
        // ✅ [LOGIC AUTO CUT] Dùng biến GLOBAL_AUTO_CUT_ENABLED đã chốt
        // =================================================================
        if (res.data.hasWatermark && GLOBAL_AUTO_CUT_ENABLED) {
            
            // A. Log báo đang cắt
            const cuttingDiv = document.createElement('div');
            cuttingDiv.className = "log-line text-yellow-400 font-bold animate-pulse";
            cuttingDiv.innerText = `> ✂️ [AUTO] Phát hiện WM -> Đang cắt file: ${res.data.fileName}...`;
            logC.appendChild(cuttingDiv);
            logC.scrollTop = logC.scrollHeight;

            // B. Gọi API Cắt
            try {
                const cutRes = await fetch('/api/execute-cut', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({ filesToCut: [res.data] })
                });
                const cutData = await cutRes.json();

                if (cutData.success) {
                    // Update trạng thái trong RAM thành Sạch
                    if (idx !== -1) {
                        scanResults[idx].hasWatermark = false;
                        scanResults[idx].isSuspected = false;
                        scanResults[idx].status = 'fixed'; 
                    } else {
                        // Nếu là file mới push vào mà index bị lệch
                        const newIdx = scanResults.findIndex(r => r.fileName === res.data.fileName);
                        if(newIdx !== -1) {
                             scanResults[newIdx].hasWatermark = false;
                             scanResults[newIdx].isSuspected = false;
                             scanResults[newIdx].status = 'fixed';
                        }
                    }

                    // C. Log báo thành công
                    const successDiv = document.createElement('div');
                    successDiv.className = "log-line text-green-400 font-bold";
                    successDiv.innerText = `> ✅ [AUTO] Đã cắt xong: ${res.data.fileName}`;
                    logC.appendChild(successDiv);
                    logC.scrollTop = logC.scrollHeight;
                }
            } catch (err) {
                console.error("Auto Cut Error:", err);
                const errDiv = document.createElement('div');
                errDiv.className = "log-line text-red-500";
                errDiv.innerText = `> ❌ [AUTO] Lỗi cắt file ${res.data.fileName}: ${err.message}`;
                logC.appendChild(errDiv);
            }
        }
    }
});

// Hàm chọn tất cả các task (chỉ chọn các ô không bị disable)
function toggleAllTasks(source) {
    // Lấy tất cả checkbox task chưa bị disable
    const checkboxes = document.querySelectorAll('.task-checkbox:not([disabled])');
    
    checkboxes.forEach(cb => {
        cb.checked = source.checked;
    });

    // Cập nhật lại trạng thái nút Retry ngay lập tức
    updateRetryButton();
}

// --- 1. HÀM MỞ REPORT ---
async function openReportModal() {
    if (!currentProjectPath) return alert("Chưa chọn Project!");
    
    document.getElementById('reportModal').classList.remove('hidden');
    const tbody = document.getElementById('reportTableBody');
    tbody.innerHTML = '<tr><td colspan="4" class="text-center p-4">⏳ Đang tải...</td></tr>';

    try {
        const res = await fetch('/api/get-report-content', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ projectPath: currentProjectPath })
        });
        const data = await res.json();
        
        if (data.success) {
            tbody.innerHTML = "";
            data.data.forEach((row, idx) => {
                const tr = document.createElement('tr');
                tr.className = "hover:bg-gray-800 transition";
                
                // Màu sắc email: Nếu "Chưa gán" hoặc lỗi -> Đỏ, Có -> Xanh
                const mailColor = (row.email === "Chưa gán" || row.status.includes("❌")) ? "text-red-400" : "text-green-400";
                
                tr.innerHTML = `
                    <td class="p-2 text-center text-gray-500">${idx + 1}</td>
                    <td class="p-2 font-bold text-blue-300 truncate max-w-[250px]" title="${row.fileName}">${row.fileName}</td>
                    <td class="p-2">${row.status}</td>
                    <td class="p-2">
                        <button onclick="openChangeEmail('${row.fileName}')" 
                            class="${mailColor} hover:text-white hover:bg-gray-700 px-2 py-1 rounded border border-gray-700/50 transition flex items-center gap-2 w-full">
                            📧 <span class="truncate">${row.email}</span> ✏️
                        </button>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center text-red-500">Lỗi: ${e.message}</td></tr>`;
    }
}

// --- 2. HÀM MỞ BẢNG CHỌN ACC (SINGLE MODE) ---
function openChangeEmail(fileName) {
    targetReportFile = fileName; // Đánh dấu đang sửa file này
    
    // Mở modal chọn acc như bình thường
    openSelectAccModal();
    
    // Tùy chỉnh lại giao diện Modal một chút cho người dùng biết
    document.querySelector('#selectAccModal h3').innerText = `✏️ Đổi Acc cho: ${fileName}`;
    document.getElementById('autoSelectNum').parentElement.classList.add('hidden'); // Ẩn chọn nhanh
    
    // ✅ YÊU CẦU 2: CHẾ ĐỘ CHỌN 1 (Thêm listener để uncheck cái khác)
    // Ta gán sự kiện onchange tạm thời cho các checkbox
    document.querySelectorAll('.acc-select-cb').forEach(cb => {
        cb.onchange = function() {
            if (this.checked && targetReportFile) {
                // Nếu đang check 1 cái, thì uncheck toàn bộ cái khác
                document.querySelectorAll('.acc-select-cb').forEach(other => {
                    if (other !== this) other.checked = false;
                });
                updateModalCount();
            }
        };
    });
}

function openUtilitiesPage() {
    switchMainView('merge');
}

function closeUtilitiesPage() {
    switchMainView('workspace');
}

async function loadProjectMp3s() {
    const container = document.getElementById('mergeListContainer');
    container.innerHTML = '<div class="text-center text-gray-500 mt-10">⏳ Đang tải danh sách file...</div>';

    try {
        const res = await fetch('/api/get-project-mp3s', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ projectPath: currentProjectPath })
        });
        const data = await res.json();
        
        if (data.success) {
            mergeFilesData = data.files;
            renderMergeList();
        } else {
            container.innerHTML = `<div class="text-center text-red-500 mt-10">Lỗi: ${data.message}</div>`;
        }
    } catch (e) {
        container.innerHTML = `<div class="text-center text-red-500 mt-10">Lỗi mạng: ${e.message}</div>`;
    }
}

function reloadMergeList() {
    loadProjectMp3s();
}

// Render danh sách có khả năng Kéo Thả (Drag & Drop)
function renderMergeList() {
    const container = document.getElementById('mergeListContainer');
    container.innerHTML = "";
    
    if (mergeFilesData.length === 0) {
        container.innerHTML = '<div class="text-center text-gray-500 mt-10">Không tìm thấy file MP3 nào trong Project này.</div>';
        return;
    }

    mergeFilesData.forEach((file, index) => {
        const div = document.createElement('div');
        div.className = "draggable-item flex items-center gap-3 bg-gray-800/50 border border-gray-700 p-3 rounded hover:bg-gray-700 transition select-none";
        div.draggable = true;
        div.dataset.index = index; // Lưu vị trí hiện tại

        div.innerHTML = `
            <div class="cursor-grab text-gray-500 hover:text-white px-2">
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" /></svg>
            </div>
            <input type="checkbox" class="merge-cb w-4 h-4 cursor-pointer accent-blue-500" 
                onchange="toggleMergeFile(${index}, this.checked)" 
                ${file.checked ? 'checked' : ''}>
            
            <div class="flex-1 font-mono text-sm text-blue-200 truncate">
                ${file.name}
            </div>
            <div class="text-[10px] text-gray-500 bg-black/20 px-2 py-1 rounded">
                Part ${index + 1}
            </div>
        `;

        // --- Event Listeners cho Drag & Drop ---
        div.addEventListener('dragstart', handleDragStart);
        div.addEventListener('dragover', handleDragOver);
        div.addEventListener('drop', handleDrop);
        div.addEventListener('dragenter', handleDragEnter);
        div.addEventListener('dragleave', handleDragLeave);

        container.appendChild(div);
    });
}

function toggleMergeFile(index, checked) {
    if(mergeFilesData[index]) mergeFilesData[index].checked = checked;
}

// --- LOGIC KÉO THẢ (NATIVE HTML5) ---
let dragSrcIndex = null;

function handleDragStart(e) {
    this.classList.add('dragging');
    dragSrcIndex = Number(this.dataset.index);
    e.dataTransfer.effectAllowed = 'move';
}

function handleDragOver(e) {
    if (e.preventDefault) e.preventDefault(); // Cho phép drop
    e.dataTransfer.dropEffect = 'move';
    return false;
}

function handleDragEnter(e) {
    this.classList.add('bg-gray-600'); // Highlight vùng drop
}

function handleDragLeave(e) {
    this.classList.remove('bg-gray-600');
}

function handleDrop(e) {
    if (e.stopPropagation) e.stopPropagation();
    
    const dropTargetIndex = Number(this.dataset.index);

    if (dragSrcIndex !== dropTargetIndex) {
        // Hoán đổi vị trí trong mảng dữ liệu
        const itemToMove = mergeFilesData[dragSrcIndex];
        mergeFilesData.splice(dragSrcIndex, 1); // Xóa cũ
        mergeFilesData.splice(dropTargetIndex, 0, itemToMove); // Chèn mới
        
        // Render lại để cập nhật giao diện
        renderMergeList();
    }
    
    this.classList.remove('bg-gray-600');
    return false;
}

// --- LOGIC EXECUTE MERGE ---
async function executeMerge() {
    // 1. Lọc các file được check
    const filesToMerge = mergeFilesData
        .filter(f => f.checked)
        .map(f => f.path);

    if (filesToMerge.length < 2) return alert("Cần chọn ít nhất 2 file để nối!");

    const btn = document.querySelector('button[onclick="executeMerge()"]');
    const oldText = btn.innerHTML;
    btn.innerHTML = "⏳ Đang nối...";
    btn.disabled = true;

    try {
        const res = await fetch('/api/execute-merge', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ 
                projectPath: currentProjectPath,
                filesToMerge: filesToMerge
            })
        });
        const data = await res.json();
        
        if (data.success) {
            alert("🎉 " + data.message);
            // Có thể reload lại list để thấy file _Full vừa tạo (nếu muốn)
        } else {
            alert("❌ Lỗi: " + data.message);
        }
    } catch (e) {
        alert("Lỗi kết nối: " + e.message);
    } finally {
        btn.innerHTML = oldText;
        btn.disabled = false;
    }
}

socket.on('queue_update', (count) => {
    const el = document.getElementById('statQueue');
    if(el) {
        el.innerText = count;
        // Hiệu ứng visual: Nếu có hàng đợi > 0 thì cho nó sáng lên/nhấp nháy
        if (count > 0) {
            el.classList.add('animate-pulse', 'text-pink-300');
            el.classList.remove('text-pink-400');
        } else {
            el.classList.remove('animate-pulse', 'text-pink-300');
            el.classList.add('text-pink-400');
        }
    }
});

updateStats();