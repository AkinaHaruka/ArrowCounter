import { BASE_URL } from '../config';
import { request } from './request';

interface ExportLinkResponse {
  download_url: string;
  filename: string;
  expires_in: number;
}

/**
 * 适配微信小程序生态的 Excel (.xlsx) 成绩单导出流程：
 * 1. 向后端申请短期无状态签名链接（含规范中文文件名）
 * 2. 通过 wx.downloadFile 下载到本地 USER_DATA_PATH（保留文件名）
 * 3. 调用 wx.openDocument({ showMenu: true }) 供教师直接预览、转发给好友或保存
 */
export async function exportAndPreviewTaskExcel(taskId: number): Promise<void> {
  wx.showLoading({ title: '正在生成成绩单...', mask: true });
  try {
    const linkInfo = await request<ExportLinkResponse>({
      url: `/tasks/${taskId}/export-link/`,
      method: 'POST',
    });

    // 若后端因反向代理返回了不同主机，确保基于 config.ts 的 BASE_URL 兼容访问
    let downloadUrl = linkInfo.download_url;
    if (downloadUrl.startsWith('/')) {
      downloadUrl = `${BASE_URL}${downloadUrl}`;
    }

    const safeFilename = (linkInfo.filename || `task_${taskId}_scores.xlsx`).replace(
      /[\\/:*?"<>|]/g,
      '_'
    );
    const localFilePath = `${wx.env.USER_DATA_PATH}/${safeFilename}`;

    await new Promise<void>((resolve, reject) => {
      wx.downloadFile({
        url: downloadUrl,
        filePath: localFilePath,
        success: (res) => {
          if (res.statusCode === 200) {
            resolve();
          } else {
            reject(new Error(`下载失败 (${res.statusCode})`));
          }
        },
        fail: (err) => {
          reject(new Error(err.errMsg || '文件下载失败，请检查域名白名单配置'));
        },
      });
    });

    wx.hideLoading();

    await new Promise<void>((resolve, reject) => {
      wx.openDocument({
        filePath: localFilePath,
        fileType: 'xlsx',
        showMenu: true,
        success: () => resolve(),
        fail: (err) => reject(new Error(err.errMsg || '无法打开 Excel 文档预览')),
      });
    });
  } catch (err) {
    wx.hideLoading();
    const message = err instanceof Error ? err.message : '成绩单导出失败';
    wx.showToast({ title: message, icon: 'none', duration: 2600 });
    throw err;
  }
}
