/* Clean Alert Wrapper using SweetAlert2 */
(function () {
    const getAlertType = (msg) => {
        const text = String(msg).toLowerCase();
        if (text.includes('lỗi') || text.includes('error') || text.includes('thất bại') || text.includes('hết') || text.includes('thiếu')) {
            return { icon: 'error', title: 'Thông báo lỗi' };
        }
        if (text.includes('thành công') || text.includes('đã thêm') || text.includes('đã xóa') || text.includes('đã lưu') || text.includes('đã cập nhật') || text.includes('hoàn tất') || text.includes('saved')) {
            return { icon: 'success', title: 'Thành công' };
        }
        return { icon: 'info', title: 'Thông báo' };
    };

    window.alert = function (message) {
        const { icon, title } = getAlertType(message);
        Swal.fire({
            icon,
            title,
            text: String(message),
            confirmButtonText: 'Đóng',
            buttonsStyling: false,
            customClass: {
                popup: 'clean-swal-popup',
                confirmButton: 'clean-swal-btn'
            }
        });
    };
})();
