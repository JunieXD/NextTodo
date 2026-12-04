import init, { Server } from "./nexttodo_web_exp.js";

function v7() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let t = Date.now();
  for (let i = 5; i >= 0; i--) { b[i] = t % 256; t = Math.floor(t / 256); }
  b[6] = (b[6] & 0x0f) | 0x70; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

let stage = "加载程序";
const say = (text) => postMessage({ type: "progress", text });

onmessage = async ({ data: { phase, n } }) => {
  const r = {};
  let s, msg;
  try {
    if (typeof FileSystemFileHandle?.prototype?.createSyncAccessHandle !== "function") {
      throw new Error("这个浏览器不支持在网页里保存数据（缺少 OPFS 的 createSyncAccessHandle）");
    }
    say("正在加载程序…");
    let t = performance.now();
    await init();
    r.load_ms = Math.round(performance.now() - t);
    stage = "打开数据库";
    say("正在打开数据库…");
    t = performance.now();
    s = await Server.open(true);
    r.open_ms = Math.round(performance.now() - t);
    const call = async (m, p, b) => {
      const [status, body] = await s.fetch(m, "/api/v1" + p, b === undefined ? undefined : JSON.stringify(b));
      if (status !== 200) throw new Error(`${m} ${p} 返回 ${status}：${body.slice(0, 200)}`);
      return JSON.parse(body);
    };
    if (phase === 1) {
      stage = "写入事项";
      let prev = null;
      const lat = [];
      t = performance.now();
      for (let i = 0; i < n; i++) {
        const id = v7(), ops = [{ op: "task.create", id, title: `测试事项 ${i + 1}` }];
        if (prev && i % 2) ops.push({ op: "dep.add", before: prev, after: id });
        const t0 = performance.now();
        await call("POST", "/mutations", { id: v7(), ops });
        lat.push(performance.now() - t0);
        prev = id;
        if ((i + 1) % 50 === 0) say(`正在新建事项 ${i + 1} / ${n}…`);
      }
      r.write_ms = Math.round(performance.now() - t);
      lat.sort((a, b) => a - b);
      r.p50_ms = +lat[n >> 1].toFixed(1);
      r.p99_ms = +lat[Math.floor(n * 0.99)].toFixed(1);
    }
    stage = phase === 1 ? "读出事项" : "刷新后读取";
    t = performance.now();
    const snap = await call("GET", "/snapshot");
    r.read_ms = Math.round(performance.now() - t);
    r.tasks = snap.tasks.length;
    r.deps = snap.dependencies.length;
    msg = { type: "done", r };
  } catch (e) {
    msg = { type: "failed", stage, error: String(e?.message ?? e) };
  }
  if (s) {
    try {
      s.close();
    } catch (e) {
      if (msg.type === "done") msg = { type: "failed", stage: "关闭数据库", error: String(e?.message ?? e) };
    }
  }
  postMessage(msg);
};
