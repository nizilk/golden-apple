
// ============================================================
// 该文件为工具函数文件。
// ============================================================

export function joinPath(...parts) {
    return parts
        .filter(p => p !== undefined && p !== null && p !== '')
        .map((p, i) => {
            p = String(p);
            if (i === 0) return p.replace(/[\\/]+$/, '');
            return p.replace(/^[\\/]+|[\\/]+$/g, '');
        })
        .join('/');
}
