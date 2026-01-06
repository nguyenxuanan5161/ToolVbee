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
    
    // Sắp xếp: Pending lên đầu, Done xuống cuối
    list.sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return 0;
    });

    if (list.length === 0) {
        container.innerHTML = `<div class="text-slate-600 text-[10px] italic text-center py-4">Chưa có file nào trong hàng đợi.</div>`;
        return;
    }

    list.forEach(item => {
        const div = document.createElement('div');
        let statusColor = "border-l-4 border-slate-500";
        let statusIcon = "⏳";
        
        if (item.status === 'processing') {
            statusColor = "border-l-4 border-yellow-500 bg-yellow-900/10";
            statusIcon = "⚡";
        } else if (item.status === 'done') {
            statusColor = "border-l-4 border-green-500 opacity-50";
            statusIcon = "✅";
        } else if (item.status === 'error') {
            statusColor = "border-l-4 border-red-500";
            statusIcon = "❌";
        }

        div.className = `flex justify-between items-center bg-navy-900 p-2 rounded text-xs mb-1 ${statusColor}`;
        div.innerHTML = `
            <div class="truncate flex-1">
                <div class="font-bold text-slate-300 truncate" title="${item.name}">${item.name}</div>
                <div class="text-[9px] text-slate-500">Chars: ${item.content.length.toLocaleString()} | Status: ${item.status}</div>
            </div>
            <div class="flex items-center gap-2">
                <span>${statusIcon}</span>
                <button onclick="deleteBulkItem(${item.id})" class="text-slate-600 hover:text-red-400 font-bold px-2">✕</button>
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
    // Lọc ra các file chưa chạy (pending)
    bulkQueue = list.filter(f => f.status === 'pending');

    if (bulkQueue.length === 0) return alert("Không có file nào ở trạng thái Chờ (Pending)!");

    isBulkRunning = true;
    
    // Update UI button
    const btn = document.getElementById('btnStartBulk');
    btn.innerHTML = `<span class="animate-spin">🔄</span> Đang chạy...`;
    btn.disabled = true;
    document.getElementById('fileInput').disabled = true; // Khóa input đơn
    
    // Bắt đầu xử lý file đầu tiên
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