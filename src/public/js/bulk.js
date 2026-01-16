// FILE: src/public/js/bulk.js

let isBulkRunning = false; // Cờ kiểm soát chế độ chạy
let bulkQueue = []; // Danh sách hàng đợi tạm thời trong RAM để loop

// --- UI TAB LOGIC ---
function switchInputTab(mode) {
    const tabSingle = document.getElementById('tabSingle');
    const tabBulk = document.getElementById('tabBulk');
    const panelSingle = document.getElementById('panelSingle');
    const panelBulk = document.getElementById('panelBulk');

    if (mode === 'single') {
        tabSingle.className = "flex-1 pb-2 text-[10px] font-bold uppercase text-gold-500 border-b-2 border-gold-500 transition-all";
        tabBulk.className = "flex-1 pb-2 text-[10px] font-bold uppercase text-slate-500 border-b-2 border-transparent hover:text-slate-300 transition-all";
        panelSingle.classList.remove('hidden');
        panelBulk.classList.add('hidden');
    } else {
        tabBulk.className = "flex-1 pb-2 text-[10px] font-bold uppercase text-blue-400 border-b-2 border-blue-400 transition-all";
        tabSingle.className = "flex-1 pb-2 text-[10px] font-bold uppercase text-slate-500 border-b-2 border-transparent hover:text-slate-300 transition-all";
        panelBulk.classList.remove('hidden');
        panelSingle.classList.add('hidden');
        
        // Load lại danh sách khi chuyển tab
        renderBulkList();
    }
}

// --- XỬ LÝ UPLOAD FILE ---
document.addEventListener('DOMContentLoaded', () => {
    const bulkInput = document.getElementById('bulkFileInput');
    if (bulkInput) {
        bulkInput.addEventListener('change', async (e) => {
            const files = e.target.files;
            if (!files.length) return;

            // Xử lý từng file
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                await processAndSaveFile(file);
            }
            
            // Reset input và render lại
            bulkInput.value = "";
            renderBulkList();
        });
    }
    
    // Init DB ngay khi load trang
    initDB().then(renderBulkList);
});

async function processAndSaveFile(file) {
    try {
        // Đọc nội dung Word ngay tại Client (Không tốn băng thông upload)
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer: arrayBuffer });
        const textContent = result.value.trim();

        if (textContent.length < 10) return; // Bỏ qua file rác

        const fileObj = {
            id: Date.now() + Math.random(), // Unique ID
            name: file.name,
            content: textContent,
            status: 'pending', // pending, processing, done, error
            addedAt: new Date().toISOString()
        };

        await addFileToDB(fileObj);
        console.log(`✅ Đã lưu vào DB: ${file.name}`);
    } catch (e) {
        console.error("Lỗi đọc file:", file.name, e);
        alert(`Lỗi đọc file ${file.name}: ${e.message}`);
    }
}

// --- RENDER DANH SÁCH ---
async function renderBulkList() {
    const list = await getAllFilesFromDB();
    const container = document.getElementById('bulkListContainer');
    const countEl = document.getElementById('bulkQueueCount');
    
    container.innerHTML = "";
    countEl.innerText = list.length;
    
    // Sort: Pending lên đầu
    list.sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return 0;
    });

    if (list.length === 0) {
        container.innerHTML = `<div class="text-slate-600 text-[10px] italic text-center py-4">Chưa có file nào.</div>`;
        return;
    }

    list.forEach(item => {
        const div = document.createElement('div');
        let statusColor = "border-l-4 border-slate-500";
        let statusIcon = "⏳";
        
        // Logic disable checkbox nếu file đã chạy xong hoặc đang chạy
        let isCheckboxDisabled = false;
        let isChecked = true; // Mặc định checked

        if (item.status === 'processing') {
            statusColor = "border-l-4 border-yellow-500 bg-yellow-900/10";
            statusIcon = "⚡";
            isCheckboxDisabled = true;
            isChecked = true;
        } else if (item.status === 'done') {
            statusColor = "border-l-4 border-green-500 opacity-50";
            statusIcon = "✅";
            isCheckboxDisabled = false; // Vẫn cho check để có thể retry nếu muốn (logic mở rộng sau này)
            isChecked = false; // Đã xong thì bỏ check mặc định
        } else if (item.status === 'error') {
            statusColor = "border-l-4 border-red-500";
            statusIcon = "❌";
            isChecked = true; // Lỗi thì check để chạy lại
        }

        // --- UI ITEM MỚI VỚI CHECKBOX ---
        div.className = `flex justify-between items-center bg-navy-900 p-2 rounded text-xs mb-1 group hover:bg-navy-800 transition ${statusColor}`;
        div.innerHTML = `
            <div class="flex items-center gap-2 flex-1 overflow-hidden">
                <input type="checkbox" 
                       class="bulk-item-cb cursor-pointer rounded border-slate-600 bg-slate-800 text-blue-500 w-3.5 h-3.5 shrink-0" 
                       value="${item.id}" 
                       ${isChecked ? 'checked' : ''} 
                       ${isCheckboxDisabled ? 'disabled' : ''}>
                
                <div class="truncate flex-1 cursor-pointer" onclick="openBulkEditor(${item.id})">
                    <div class="font-bold text-slate-300 truncate group-hover:text-cyan-400 transition select-none" title="${item.name}">${item.name}</div>
                    <div class="text-[9px] text-slate-500 select-none">Chars: ${item.content.length.toLocaleString()} | Status: ${item.status}</div>
                </div>
            </div>
            
            <div class="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition pl-2">
                <button onclick="loadToSingleInput(${item.id})" title="Đẩy sang Tab Nhập liệu đơn" class="p-1.5 hover:bg-blue-600/20 rounded text-blue-400 hover:text-blue-300">📥</button>
                <button onclick="openBulkEditor(${item.id})" title="Chỉnh sửa nội dung" class="p-1.5 hover:bg-gold-600/20 rounded text-gold-500 hover:text-gold-300">✏️</button>
                <button onclick="deleteBulkItem(${item.id})" title="Xóa file này" class="p-1.5 hover:bg-red-600/20 rounded text-slate-600 hover:text-red-400">✕</button>
            </div>
        `;
        container.appendChild(div);
    });
}

async function deleteBulkItem(id) {
    if (isBulkRunning) return alert("Không thể xóa khi đang chạy hàng loạt!");
    await deleteFileFromDB(id);
    renderBulkList();
}

async function clearBulkDB() {
    if (isBulkRunning) return alert("Không thể xóa khi đang chạy!");
    if (!confirm("Xóa toàn bộ danh sách chờ?")) return;
    await clearAllDB();
    renderBulkList();
}

// --- LOGIC CHẠY HÀNG LOẠT (CORE) ---
async function startBulkQueue() {
    const list = await getAllFilesFromDB();
    
    // 1. Lấy danh sách ID đang được tích chọn trên giao diện
    const checkboxes = document.querySelectorAll('.bulk-item-cb:checked');
    const checkedIds = Array.from(checkboxes).map(cb => Number(cb.value)); // Convert value string -> number ID

    // 2. Lọc ra các file: 
    //    - Trạng thái là 'pending' HOẶC 'error' (để chạy lại file lỗi)
    //    - ID nằm trong danh sách đã chọn
    bulkQueue = list.filter(f => 
        (f.status === 'pending' || f.status === 'error') && 
        checkedIds.includes(f.id)
    );

    if (bulkQueue.length === 0) return alert("Vui lòng tích chọn ít nhất một file (Pending/Error) để chạy!");

    isBulkRunning = true;
    
    // Update UI button
    const btn = document.getElementById('btnStartBulk');
    btn.innerHTML = `<span class="animate-spin">🔄</span> Đang chạy (${bulkQueue.length})...`;
    btn.disabled = true;
    document.getElementById('bulkFileInput').disabled = true;
    
    // Bắt đầu xử lý
    processNextBulkFile();
}

async function processNextBulkFile() {
    if (bulkQueue.length === 0) {
        // HẾT HÀNG ĐỢI
        finishBulkQueue();
        return;
    }

    const currentFile = bulkQueue[0]; // Lấy file đầu tiên
    
    console.log(`🚀 [BULK] Bắt đầu xử lý: ${currentFile.name}`);
    
    // 1. Cập nhật trạng thái trong DB -> Processing
    await updateFileStatusInDB(currentFile.id, 'processing');
    renderBulkList(); // Render lại để thấy màu vàng

    // 2. Gọi API Split (Tạo project trên server)
    // Tái sử dụng logic của handleSplit() nhưng sửa đổi input
    try {
        const res = await fetch("/api/split-text", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                textContent: currentFile.content,
                storyName: currentFile.name,
            }),
        });
        
        const data = await res.json();
        
        if (data.success) {
            // Cập nhật lại biến toàn cục bên script.js để socket nó hiểu
            // Lưu ý: Các biến này ở global scope của script.js, ta truy cập thông qua window hoặc biến global nếu module cho phép.
            // Vì script.js đang dùng type="module" nên không gán window được dễ dàng.
            // GIẢI PHÁP: Ta sẽ dispatch một sự kiện Custom hoặc gọi hàm global nếu setup.
            
            // Ở đây ta giả lập hành động Click nút Run bằng cách emit socket trực tiếp
            // Vì ta có biến `socket` ở global scope (từ script.js nếu bỏ type module hoặc window.socket)
            
            console.log(`📂 [BULK] Project tạo xong: ${data.folderName}`);
            
            // Emit lệnh Start Bot (Mượn logic executeStartBot của script.js nhưng gọi socket trực tiếp)
            // Cần lấy cấu hình từ UI (Speed, Thread)
            const threadCount = parseInt(document.getElementById('threadCount').value) || 1;
            const speedVal = parseFloat(document.getElementById('speedInput').value) || 1.15;
            const accounts = []; // Auto chọn
            
            // START BOT
            socket.emit('start_bot', { 
                filesList: data.filesList, 
                projectPath: data.projectPath, 
                threads: threadCount,
                speed: speedVal,
                specificAccounts: accounts
            });

            // Bây giờ ta ngồi chờ sự kiện 'process_finished' từ Socket
            // Logic chờ nằm ở script.js, ta cần hook vào đó.
        } else {
            throw new Error(data.message);
        }

    } catch (e) {
        console.error(`❌ [BULK] Lỗi file ${currentFile.name}:`, e);
        await updateFileStatusInDB(currentFile.id, 'error');
        
        // Remove khỏi queue và chạy tiếp file sau
        bulkQueue.shift();
        setTimeout(processNextBulkFile, 2000); 
    }
}

function finishBulkQueue() {
    isBulkRunning = false;
    const btn = document.getElementById('btnStartBulk');
    btn.innerHTML = `🚀 Chạy Hàng Loạt`;
    btn.disabled = false;
    document.getElementById('fileInput').disabled = false;
    alert("🎉 Đã chạy xong toàn bộ danh sách Hàng Loạt!");
    renderBulkList();
}

// --- LOGIC LOAD TO SINGLE INPUT ---
async function loadToSingleInput(id) {
    try {
        const file = await getFileFromDB(id);
        if (!file) return alert("File không tồn tại!");

        // 1. Đẩy nội dung vào Editor chính
        const editor = document.getElementById('mainEditor');
        editor.value = file.content;
        
        // 2. Trigger sự kiện update word count
        updateWordCount(); // Hàm này ở script.js
        
        // 3. Giả lập file input (optional - để lưu tên file)
        // Ta tạo một File object giả để script.js có thể lấy tên file khi bấm "Tạo Project"
        const dataTransfer = new DataTransfer();
        const fakeFile = new File([file.content], file.name, { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
        dataTransfer.items.add(fakeFile);
        document.getElementById('fileInput').files = dataTransfer.files;

        // 4. Chuyển Tab
        switchInputTab('single');
        
        // 5. Hiệu ứng báo thành công
        alert(`✅ Đã load file "${file.name}" sang tab Đơn Lẻ!`);
        
    } catch (e) {
        console.error(e);
        alert("Lỗi khi load file: " + e.message);
    }
}


// --- LOGIC BULK EDITOR (TERMINAL) ---
let currentEditingId = null;

async function openBulkEditor(firstIdToOpen = null) {
    document.getElementById('bulkEditModal').classList.remove('hidden');
    
    // Render danh sách bên trái modal
    await renderEditorSidebar();

    // Nếu có ID chỉ định thì mở luôn, ko thì mở cái đầu tiên
    if (firstIdToOpen) {
        loadContentToEditor(firstIdToOpen);
    } else {
        // Mặc định chọn cái đầu tiên trong list
        const list = await getAllFilesFromDB();
        if (list.length > 0) loadContentToEditor(list[0].id);
    }
}

function closeBulkEditor() {
    document.getElementById('bulkEditModal').classList.add('hidden');
    renderBulkList(); // Refresh lại list ngoài dashboard để cập nhật số chars mới (nếu có sửa)
}

async function renderEditorSidebar(filterText = "") {
    const list = await getAllFilesFromDB();
    const container = document.getElementById('bulkEditorList');
    container.innerHTML = "";

    // Lọc nếu có search
    const filteredList = list.filter(f => f.name.toLowerCase().includes(filterText.toLowerCase()));

    filteredList.forEach(item => {
        const div = document.createElement('div');
        // Highlight item đang chọn
        const isActive = item.id === currentEditingId;
        const activeClass = isActive ? "bg-cyan-900/40 border-l-2 border-cyan-400" : "hover:bg-white/5 border-l-2 border-transparent opacity-70 hover:opacity-100";
        
        div.className = `p-2 cursor-pointer text-xs mb-1 transition flex justify-between items-center ${activeClass}`;
        div.onclick = () => loadContentToEditor(item.id);
        
        div.innerHTML = `
            <span class="truncate font-mono ${isActive ? 'text-cyan-300 font-bold' : 'text-slate-400'}">${item.name}</span>
            ${item.status === 'done' ? '✅' : ''}
        `;
        container.appendChild(div);
    });
}

function filterBulkEditorList() {
    const txt = document.getElementById('bulkSearchInput').value;
    renderEditorSidebar(txt);
}

async function loadContentToEditor(id) {
    // 1. Lưu file cũ nếu đang sửa dở (Auto Save logic - optional)
    // if (currentEditingId) await saveCurrentBulkFile(false); 

    const file = await getFileFromDB(id);
    if (!file) return;

    currentEditingId = id;
    
    // UI Update
    document.getElementById('currentEditFileName').innerText = file.name;
    document.getElementById('bulkEditorTextarea').value = file.content;
    updateEditCharCount();
    
    // Re-render sidebar để highlight item mới
    renderEditorSidebar(document.getElementById('bulkSearchInput').value);
}

async function saveCurrentBulkFile(showNoti = true) {
    if (!currentEditingId) return;

    const newContent = document.getElementById('bulkEditorTextarea').value;
    await updateFileContentInDB(currentEditingId, newContent);

    if (showNoti) {
        // Hiệu ứng "Đã lưu"
        const statusEl = document.getElementById('bulkEditStatus');
        statusEl.classList.remove('opacity-0');
        setTimeout(() => statusEl.classList.add('opacity-0'), 2000);
    }
    
    updateEditCharCount();
}

// Tiện ích đếm ký tự trong modal
document.getElementById('bulkEditorTextarea').addEventListener('input', updateEditCharCount);

function updateEditCharCount() {
    const val = document.getElementById('bulkEditorTextarea').value;
    document.getElementById('currentEditCharCount').innerText = val.length.toLocaleString();
}

// Phím tắt CTRL+S trong Editor
document.getElementById('bulkEditorTextarea').addEventListener('keydown', function(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        saveCurrentBulkFile();
    }
});

// --- BATCH REMOVE LOGIC (CÔNG CỤ QUÉT NGƯỢC TỪ INTRO) ---

let batchRemoveCandidates = []; 
// Đây là đoạn text mốc để nhận diện Intro
// Hệ thống sẽ tìm đoạn này, và xóa TẤT CẢ những gì nằm TRƯỚC nó + CHÍNH NÓ.
const INTRO_START_MARKER = "Chào mừng bạn đã đến với Hồ Tiêu Audio";
// (Lấy đoạn đuôi cho chắc chắn, vì đoạn đầu 'Chào mừng...' có thể biến thiên)

async function openBatchTitleRemover() {
    const list = await getAllFilesFromDB();
    if (list.length === 0) return alert("Danh sách trống!");

    batchRemoveCandidates = [];
    const container = document.getElementById('batchRemoveList');
    container.innerHTML = "";

    // Cập nhật tiêu đề Modal
    const modalTitle = document.querySelector('#batchRemoveModal h3');
    if(modalTitle) modalTitle.innerHTML = `✂️ CẮT BỎ PHẦN ĐẦU (GIỮ INTRO)`;

    // Cập nhật tiêu đề cột trong bảng (Tìm thẻ header cột cuối cùng)
    const headerCol = document.querySelector('#batchRemoveModal .flex.bg-black\\/40 .text-red-400');
    if(headerCol) headerCol.innerText = "Nội dung sẽ bị xóa (Title/Author)";

    list.forEach((file, index) => {
        let textToRemove = "";
        let shouldCheck = false;
        let statusIcon = "❓";
        let highlightClass = "text-slate-500 italic";

        // --- LOGIC MỚI: TÌM ĐIỂM BẮT ĐẦU INTRO ---
        // Sử dụng regex để không phân biệt hoa thường (case-insensitive)
        const regex = new RegExp(INTRO_START_MARKER, "i");
        const match = file.content.match(regex);

        if (match) {
            // match.index là vị trí bắt đầu của chữ "Chào mừng..."
            // Nếu index > 0 nghĩa là có văn bản phía trước (Tên truyện, Tác giả...)
            if (match.index > 0) {
                textToRemove = file.content.substring(0, match.index);
                shouldCheck = true; // Có rác ở đầu -> Tự động chọn
                statusIcon = "✂️";
                highlightClass = "text-red-400 font-bold";
            } else {
                // Intro nằm ngay đầu file -> File sạch -> Không cần xóa
                textToRemove = "(File sạch - Intro nằm ngay đầu)";
                shouldCheck = false;
                statusIcon = "✅";
                highlightClass = "text-green-500";
            }
        } else {
            // Không tìm thấy Intro -> Có thể là truyện chưa có Intro hoặc format lạ
            textToRemove = "(Không tìm thấy câu Intro 'Chào mừng...')";
            shouldCheck = false; 
            statusIcon = "⚠️";
        }

        // Lưu dữ liệu để xử lý sau
        batchRemoveCandidates.push({
            id: file.id,
            originalContent: file.content,
            cutIndex: match ? match.index : -1, // Lưu vị trí cắt
            checked: shouldCheck
        });

        // UI hiển thị
        const bgClass = shouldCheck ? "bg-red-900/10 border-red-500/30" : "bg-navy-900/50 border-white/5 opacity-60";

        const div = document.createElement('div');
        div.className = `flex items-center p-2 rounded hover:bg-navy-800 transition text-xs border mb-1 ${bgClass}`;
        div.innerHTML = `
            <div class="w-10 text-center shrink-0">
                <input type="checkbox" class="batch-remove-cb cursor-pointer" 
                    data-idx="${index}" 
                    ${shouldCheck ? 'checked' : ''} 
                    onchange="updateBatchCount()">
            </div>
            <div class="w-1/4 px-2 truncate font-mono text-cyan-300 font-bold" title="${file.name}">
                ${file.name}
            </div>
            <div class="w-8 text-center" title="Trạng thái">${statusIcon}</div>
            <div class="flex-1 px-2 font-mono ${highlightClass} border-l border-white/10 ml-2 truncate" title="${textToRemove}">
                ${textToRemove}
            </div>
        `;
        container.appendChild(div);
    });

    updateBatchCount();
    document.getElementById('batchRemoveModal').classList.remove('hidden');
}

function updateBatchCount() {
    const checked = document.querySelectorAll('.batch-remove-cb:checked').length;
    document.getElementById('countBatchRemove').innerText = checked;
}

function toggleAllBatchRemove(source) {
    document.querySelectorAll('.batch-remove-cb').forEach(cb => {
        cb.checked = source.checked;
    });
    updateBatchCount();
}

async function executeBatchRemove() {
    const checkboxes = document.querySelectorAll('.batch-remove-cb:checked');
    if (checkboxes.length === 0) return alert("Bạn chưa chọn file nào!");

    if(!confirm(`Xác nhận xóa phần văn bản thừa phía trước Intro của ${checkboxes.length} file?`)) return;

    const btn = document.querySelector('button[onclick="executeBatchRemove()"]');
    const oldText = btn.innerText;
    btn.innerText = "⏳ Đang xử lý...";
    btn.disabled = true;

    try {
        let count = 0;
        
        for (const cb of checkboxes) {
            const idx = parseInt(cb.getAttribute('data-idx'));
            const item = batchRemoveCandidates[idx];

            if (item && item.cutIndex > 0) {
                // CẮT: Lấy từ vị trí Intro trở đi (Bỏ phần trước đó)
                let newContent = item.originalContent.substring(item.cutIndex);
                
                // Trim nhẹ đầu file để bỏ khoảng trắng nếu có (dù substring đã chính xác)
                // newContent = newContent.trim(); 

                await updateFileContentInDB(item.id, newContent);
                count++;
            }
        }

        alert(`✅ Đã làm sạch ${count} file (Intro được giữ nguyên)!`);
        document.getElementById('batchRemoveModal').classList.add('hidden');
        
        // Refresh Editor
        if (typeof renderEditorSidebar === 'function') {
            renderEditorSidebar(document.getElementById('bulkSearchInput').value);
            if (currentEditingId) loadContentToEditor(currentEditingId);
        }

    } catch (e) {
        alert("Lỗi: " + e.message);
    } finally {
        btn.innerText = oldText;
        btn.disabled = false;
    }
}

// --- TIỆN ÍCH CHECKBOX ---
function toggleAllBulk(source) {
    const checkboxes = document.querySelectorAll('.bulk-item-cb');
    checkboxes.forEach(cb => {
        if (!cb.disabled) {
            cb.checked = source.checked;
        }
    });
}