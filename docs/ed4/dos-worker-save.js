/* GPL-2.0-only. Normal-play entry for the existing classic DOS workers.
 * Their runtime and file inventory live in this same worker global scope. */
{
  const entry = self.location.hash.slice(1);
  if (!/^(dos-worker|dos-worker-phase9-(7|8k)-[0-9a-f]{16})\.js$/.test(entry))
    throw Error('Unknown DOS save worker entry');
  const post = self.postMessage.bind(self);
  importScripts('./dos-save-observer.js');
  let observer, rules = ['*.SAV','SAVE/','SAVES/'];
  self.addEventListener('message', event => {
    if (event.data?.name === 'wc-install' && event.data.props.ed4SavePaths)
      rules = event.data.props.ed4SavePaths.map(rule => rule.toUpperCase());
  });
  self.postMessage = (message, transfer) => {
    if (message?.name === 'ws-config' && !observer) observer = observeDosSaves(runtime.FS,rules,post);
    if (message?.name === 'ws-persist' && message.props.ed4Snapshot) {
      const info = message.props.ed4Snapshot;
      const live = Object.create(null);
      const buffers = [];
      try {
        // persist() selects files by mtime. A DOS rename can retain the old mtime.
        // Read from the same mounted filesystem and synchronous task as its inventory.
        if (observer?.openWriter()) throw Error('DOS 저장 파일 쓰기가 끝나지 않았습니다.');
        info.generation = observer?.generation ?? 0;
        for (const path of info.paths) {
          if (!(observer?.watched('/home/web_user/' + path) || /(^|\/)SAVES?\/[^/]+\.(DAT|CFG|SAV)$/i.test(path))) continue;
          const bytes = runtime.FS.readFile('/home/web_user/' + path);
          live[path] = bytes;
          buffers.push(bytes.buffer);
        }
        info.saveFiles = live;
        transfer = [...(transfer || []), ...buffers];
      } catch (error) {
        message.props.ed4SnapshotError = String(error);
      }
    }
    return post(message, transfer);
  };
  importScripts('./' + entry);
}
