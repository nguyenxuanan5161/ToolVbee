/* * FILE: src/public/js/cyber-alert.js
 * STYLE: VIPPRO TECH HUD
 */

(function() {
    const LOGO_URL = './assets/logo2.png';

    // Hàm chọn Theme màu Neon
    const getTheme = (msg) => {
        const text = String(msg).toLowerCase();
        if (text.includes('lỗi') || text.includes('error') || text.includes('thất bại')) {
            return { hex: '#f43f5e', class: 'theme-red', label: 'SYSTEM WARNING' }; // Đỏ
        }
        if (text.includes('thành công') || text.includes('ok') || text.includes('hoàn tất')) {
            return { hex: '#10b981', class: 'theme-green', label: 'SUCCESSFUL' }; // Xanh
        }
        return { hex: '#f59e0b', class: 'theme-gold', label: 'SYSTEM MESSAGE' }; // Vàng
    };

    window.alert = function(message) {
        const theme = getTheme(message);

        Swal.fire({
            // Cấu trúc HTML đậm chất công nghệ
            html: `
                <div class="${theme.class} relative overflow-hidden">
                    <div class="scanline"></div>

                    <div class="flex justify-between items-center text-[9px] font-mono text-slate-500 mb-4 border-b border-white/10 pb-1">
                        <span>/// ${theme.label} ///</span>
                        <span>ID: ${Math.floor(Math.random() * 9999)}</span>
                    </div>

                    <div class="tech-logo-wrapper">
                        <div class="tech-logo-ring" style="border-top-color: ${theme.hex}; border-bottom-color: ${theme.hex}"></div>
                        <img src="${LOGO_URL}" class="tech-logo-img" style="box-shadow: 0 0 15px ${theme.hex}">
                    </div>

                    <div class="relative z-10">
                        <h2 class="tech-title text-2xl font-bold mb-2" style="color: ${theme.hex} !important; text-shadow: 0 0 10px ${theme.hex}">
                            ${theme.label === 'SYSTEM WARNING' ? 'CẢNH BÁO' : (theme.label === 'SUCCESSFUL' ? 'HOÀN TẤT' : 'THÔNG BÁO')}
                        </h2>
                        <div class="text-sm font-mono text-slate-300 leading-relaxed px-6 py-2 border-l-2 border-white/10 bg-white/5 mx-4">
                            ${message}
                        </div>
                    </div>
                </div>
            `,
            
            // Cấu hình khung
            width: '650px', // Hình chữ nhật rộng
            background: 'transparent', // Để CSS lo phần nền
            backdrop: `rgba(0, 0, 0, 0.85)`, // Nền tối thui để popup nổi bật
            
            // Tắt các element mặc định của SweetAlert để dùng HTML custom
            showConfirmButton: true,
            confirmButtonText: 'XÁC NHẬN [ENTER]',
            buttonsStyling: false, // Tắt style mặc định nút bấm
            
            // Animation xuất hiện: Zoom siêu tốc + Fade
            showClass: { popup: 'animate__animated animate__zoomIn animate__faster' },
            hideClass: { popup: 'animate__animated animate__zoomOut animate__faster' },

            // Gắn class CSS vào
            customClass: {
                popup: 'tech-popup-container', // Class khung chính
                confirmButton: `tech-btn ${theme.class}` // Class nút bấm + màu theme
            },

            // Tự động focus vào nút để bấm Enter là tắt luôn
            didOpen: () => {
                const btn = Swal.getConfirmButton();
                if(btn) {
                    btn.style.color = theme.hex;
                    btn.style.borderColor = theme.hex;
                    btn.focus();
                }
            }
        });
    };
})();