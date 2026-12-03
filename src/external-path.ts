export const isBackupPath = (path:string) => /(^|[\\/])BACKUP[\\/]/i.test(path);
export const isMirrorPath = (path:string) => /(^|[\\/])WEB_SAVE([\\/]|$)/i.test(path)||isBackupPath(path);
