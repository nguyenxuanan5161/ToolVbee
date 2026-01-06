// FILE: src/public/js/db.js
const DB_NAME = "VbeeToolDB";
const DB_VERSION = 1;
const STORE_NAME = "bulkFiles";

let dbInstance = null;

// 1. Khởi tạo DB
function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                // Tạo bảng bulkFiles với khóa chính là id (timestamp)
                db.createObjectStore(STORE_NAME, { keyPath: "id" });
            }
        };

        request.onsuccess = (event) => {
            dbInstance = event.target.result;
            console.log("✅ IndexedDB Ready");
            resolve(dbInstance);
        };

        request.onerror = (event) => {
            console.error("❌ IndexedDB Error:", event.target.error);
            reject(event.target.error);
        };
    });
}

// 2. Thêm file vào DB
async function addFileToDB(fileObj) {
    if (!dbInstance) await initDB();
    return new Promise((resolve, reject) => {
        const tx = dbInstance.transaction([STORE_NAME], "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const request = store.add(fileObj);

        request.onsuccess = () => resolve(true);
        request.onerror = () => reject(request.error);
    });
}

// 3. Lấy toàn bộ danh sách
async function getAllFilesFromDB() {
    if (!dbInstance) await initDB();
    return new Promise((resolve, reject) => {
        const tx = dbInstance.transaction([STORE_NAME], "readonly");
        const store = tx.objectStore(STORE_NAME);
        const request = store.getAll();

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// 4. Cập nhật trạng thái file
async function updateFileStatusInDB(id, status, extraData = {}) {
    if (!dbInstance) await initDB();
    return new Promise((resolve, reject) => {
        const tx = dbInstance.transaction([STORE_NAME], "readwrite");
        const store = tx.objectStore(STORE_NAME);
        
        // Lấy record cũ trước
        const getReq = store.get(id);
        getReq.onsuccess = () => {
            const data = getReq.result;
            if (data) {
                data.status = status; // pending, processing, done, error
                // Merge thêm data (ví dụ projectPath)
                Object.assign(data, extraData);
                store.put(data); // Lưu lại
                resolve(true);
            } else {
                resolve(false);
            }
        };
        getReq.onerror = () => reject(getReq.error);
    });
}

// 5. Xóa file
async function deleteFileFromDB(id) {
    if (!dbInstance) await initDB();
    return new Promise((resolve, reject) => {
        const tx = dbInstance.transaction([STORE_NAME], "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.delete(id);
        tx.oncomplete = () => resolve(true);
    });
}

// 6. Xóa tất cả
async function clearAllDB() {
    if (!dbInstance) await initDB();
    return new Promise((resolve, reject) => {
        const tx = dbInstance.transaction([STORE_NAME], "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.clear();
        tx.oncomplete = () => resolve(true);
    });
}

// 7. Cập nhật nội dung text của file
async function updateFileContentInDB(id, newContent) {
    if (!dbInstance) await initDB();
    return new Promise((resolve, reject) => {
        const tx = dbInstance.transaction([STORE_NAME], "readwrite");
        const store = tx.objectStore(STORE_NAME);
        
        const getReq = store.get(id);
        getReq.onsuccess = () => {
            const data = getReq.result;
            if (data) {
                data.content = newContent; // Cập nhật nội dung mới
                store.put(data);
                resolve(true);
            } else {
                resolve(false);
            }
        };
        getReq.onerror = () => reject(getReq.error);
    });
}

// 8. Lấy chi tiết 1 file
async function getFileFromDB(id) {
    if (!dbInstance) await initDB();
    return new Promise((resolve, reject) => {
        const tx = dbInstance.transaction([STORE_NAME], "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(id);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}