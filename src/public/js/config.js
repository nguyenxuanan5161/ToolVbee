tailwind.config = {
    theme: {
        extend: {
            colors: {
                navy: { 800: '#1e293b', 900: '#0f172a', 950: '#020617' },
                gold: { 400: '#fbbf24', 500: '#f59e0b', 600: '#d97706', dim: 'rgba(217, 119, 6, 0.2)' },
                violet: { glow: 'rgba(139,92,246,0.3)' }
            },
            fontFamily: {
                serif: ['"Playfair Display"', 'serif'],
                sans: ['"Inter"', 'sans-serif'],
                mono: ['"JetBrains Mono"', 'monospace'],
            }
        }
    }
}