/**
 * 将用户上传的图片通过离屏 Canvas 真实裁剪为居中 1:1 正方形并输出压缩后的 DataURL。
 * 符合 PRD 简单应用图标上传规范：支持 jpg/png/ico，自动居中裁剪 1:1，可直接持久化至本地库/服务端。
 */
export function cropImageToSquareDataUrl(file: File, targetSize = 160): Promise<string> {
  return new Promise((resolve, reject) => {
    const validTypes = ['image/jpeg', 'image/png', 'image/x-icon', 'image/vnd.microsoft.icon'];
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!validTypes.includes(file.type) && !['jpg', 'jpeg', 'png', 'ico'].includes(ext)) {
      reject(new Error('仅支持 jpg、png、ico 格式的图标文件'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('图片解码失败，请更换有效图片'));
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const sx = Math.floor((img.width - side) / 2);
        const sy = Math.floor((img.height - side) / 2);

        const canvas = document.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.clearRect(0, 0, targetSize, targetSize);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}
