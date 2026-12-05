/* GPL-2.0-only. Observe the mounted MEMFS after extraction and before DOS starts.
 * Each notification owns copies of closed files from a single worker turn. */
function observeDosSaves(fs, rules, post) {
  const root = '/home/web_user/';
  const paths = new Set();
  let generation = 0, delivered = 0, timer, lastOperation;
  const watched = path => {
    if (!path.startsWith(root) || !/\.(dat|cfg|sav)$/i.test(path)) return false;
    const relative = path.slice(root.length).toUpperCase();
    return /(^|\/)SAVES?\/[^/]+$/.test(relative) || rules.some(rule =>
      rule.startsWith('*.') ? relative.endsWith(rule.slice(1)) :
      rule.endsWith('/') ? relative.startsWith(rule) : relative === rule);
  };
  const absolute = path => typeof path === 'string' ?
    (path.startsWith('/') ? path : fs.cwd() + '/' + path) : fs.getPath(path);
  // DOS stdio can buffer bytes before FS.write. Include every writable descriptor,
  // including duplicate descriptors and a temporary file renamed while still open.
  function openWriter() {
    return fs.streams.some(stream => stream && (stream.flags & 3) && watched(fs.getPath(stream.node)));
  }
  function schedule() {
    if (timer === undefined) timer = setTimeout(flush, 0);
  }
  function touch(path) {
    if (!watched(path)) return;
    if (!paths.size) post({name:'ed4-save-dirty', props:{generation:++generation}});
    paths.add(path);
    lastOperation = performance.timeOrigin + performance.now();
    schedule();
  }
  function flush() {
    timer = undefined;
    if (!paths.size || openWriter()) return; // The final close wakes this up.
    const files = Object.create(null), buffers = [];
    try {
      for (const path of paths) {
        let bytes;
        try { bytes = fs.readFile(path); }
        catch (error) { if (error.errno !== 44) throw error; bytes = null; }
        files[path.slice(root.length)] = bytes;
        if (bytes) buffers.push(bytes.buffer);
      }
      post({name:'ed4-save-closed',props:{generation,files,lastOperation}},buffers);
      delivered = generation;
      paths.clear();
    } catch (error) {
      post({name:'ed4-save-read-error',props:{generation,message:String(error)}});
      timer = setTimeout(flush,1000);
    }
  }
  for (const operation of ['mknod','truncate','unlink','rename']) {
    const original = fs[operation];
    fs[operation] = function(...args) {
      const from = absolute(args[0]);
      const to = operation === 'rename' ? absolute(args[1]) : undefined;
      const result = original.apply(this,args);
      touch(from);
      if (to) touch(to);
      return result;
    };
  }
  const write = fs.write, close = fs.close;
  fs.write = function(stream,...args) {
    const count = write.call(this,stream,...args);
    if (count && fs.isFile(stream.node.mode)) touch(fs.getPath(stream.node));
    return count;
  };
  fs.close = function(stream) {
    const path = (stream.flags & 3) && fs.getPath(stream.node);
    const result = close.call(this,stream);
    if (paths.size && path && watched(path)) {
      lastOperation = performance.timeOrigin + performance.now();
      schedule();
    }
    return result;
  };
  return {openWriter,watched,get generation(){return delivered;}};
}
