/**
 * 𝗝𝗜𝗧𝗢𝗦𝗦𝗔 𝗕𝗢𝗧 - الملف الرئيسي
 * النسخة الاحترافية v2.0
 * جاهز للاستخدام
 */

import "./config.js";
import { createRequire } from "module";
import path, { join } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import fs from "fs";
import { spawn } from "child_process";
import { tmpdir } from "os";
import { format } from "util";
import { parentPort } from "worker_threads";
import { makeWASocket, protoType, serialize } from "./lib/simple.js";
import chalk from "chalk";
import pino from "pino";
import syntaxError from "syntax-error";
import Database from "better-sqlite3";
import useSQLite from "./lib/useSQLite.js";
import { Browsers, fetchLatestWaWebVersion, makeCacheableSignalKeyStore } from "baileys";

// ======== إعدادات 𝗝𝗜𝗧𝗢𝗦𝗦𝗔 𝗕𝗢𝗧 ========
const BOT_NAME = '𝗝𝗜𝗧𝗢𝗦𝗦𝗔 𝗕𝗢𝗧'
const BOT_VERSION = 'v2.0 PRO'
// ====================================

protoType();
serialize();

global.__filename = function filename(url = import.meta.url, isWin = process.platform !== "win32") {
  if (isWin) {
    return /file:\/\//.test(url) ? fileURLToPath(url) : url;
  } else {
    return pathToFileURL(url).toString();
  }
};
global.__dirname = function dirname(url) {
  return path.dirname(global.__filename(url, true));
};
global.__require = function require(url = import.meta.url) {
  return createRequire(url);
};

const __dirname = global.__dirname(import.meta.url);

global.prefix = new RegExp("^[" + "‎xzXZ/!#$%+£¢€¥^°=¶∆×÷π√✓©®:;?&.\\-".replace(/[|\\{}[\]()^$+*?.-]/g, "\\$&") + "]");

// ======== قاعدة البيانات ========
global.db = { sqlite: null, data: null };

global.loadDatabase = function () {
  if (!global.db.sqlite) {
    const dbPath = path.resolve("./data/database.db");
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    global.db.sqlite = new Database(dbPath);
    global.db.sqlite.pragma("journal_mode = WAL");
    global.db.sqlite.pragma("synchronous = NORMAL");
    global.db.sqlite.pragma("wal_autocheckpoint = 1000");
    global.db.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS database (
        id INTEGER PRIMARY KEY,
        data TEXT
      )
    `);
  }
  if (global.db.data !== null) return;

  global.db.data = {
    users: {},
    chats: {},
    stats: {},
    msgs: {},
    sticker: {},
    settings: {}
  };

  const row = global.db.sqlite.prepare("SELECT data FROM database WHERE id = 1").get();
  if (row?.data) {
    try {
      Object.assign(global.db.data, JSON.parse(row.data));
    } catch {
      console.error("[قاعدة البيانات] الملف تالف، تمت إعادة تعيين قاعدة البيانات");
    }
  } else {
    global.db.sqlite.prepare("INSERT OR IGNORE INTO database (id, data) VALUES (1, ?)").run(JSON.stringify(global.db.data));
  }
};
loadDatabase();

// ======== إعداد الاتصال ========
const { state, saveCreds } = await useSQLite("sessions");
const { version } = await fetchLatestWaWebVersion();

const connectionOptions = {
  auth: {
    creds: state.creds,
    keys: makeCacheableSignalKeyStore(state.keys, pino().child({ level: "fatal", stream: "store" }))
  },
  version: version,
  logger: pino({ level: "silent" }),
  browser: Browsers.ubuntu("Edge"),
  generateHighQualityLinkPreview: true,
  syncFullHistory: false,
  shouldSyncHistoryMessage: () => false,
  markOnlineOnConnect: true,
  connectTimeoutMs: 60000,
  keepAliveIntervalMs: 30000,
  retryRequestDelayMs: 250,
  maxMsgRetryCount: 5,
  getMessage: async (key) => (globalThis.__getStoredMessage ? await globalThis.__getStoredMessage(key) : undefined),
  cachedGroupMetadata: (jid) => conn.chats[jid]
};

global.conn = makeWASocket(connectionOptions);

if (!conn.authState.creds.registered) {
  console.log(chalk.bgWhite(chalk.blue("جارٍ توليد رمز الاقتران...")));
  try {
    setTimeout(async () => {
      let code = await conn.requestPairingCode(global.pairingNumber);
      code = code?.match(/.{1,4}/g)?.join("-") || code;
      console.log(chalk.black(chalk.bgGreen("رمز الاقتران الخاص بك : ")), chalk.black(chalk.white(code)));
    }, 3000);
  } catch (e) {
    console.log(e);
    fs.rmSync("./sessions", { recursive: true, force: true });
    parentPort.postMessage("restart");
  }
}

if (global.db) {
  setInterval(() => {
    if (global.db.data) {
      global.db.sqlite.prepare("UPDATE database SET data = ? WHERE id = 1").run(JSON.stringify(global.db.data));
    }
    if ((global.support || {}).find) {
      const tmpFolders = [tmpdir(), "tmp"];
      tmpFolders.forEach(folder => spawn("find", [folder, "-amin", "3", "-type", "f", "-delete"]));
    }
  }, 5000);
}

// ======== تحديث حالة الاتصال ========
async function connectionUpdate(update) {
  const { receivedPendingNotifications, connection, lastDisconnect, isOnline } = update;

  if (connection === "connecting") {
    console.log(chalk.redBright(`جارٍ تفعيل ${BOT_NAME}، يرجى الانتظار لحظة...`));
  }

  if (connection === "open") {
    console.log(chalk.green(`تم الاتصال بنجاح - ${BOT_NAME} ${BOT_VERSION}`));
  }

  if (isOnline === true) console.log(chalk.green("الحالة: نشط"));
  else if (isOnline === false) console.log(chalk.red("الحالة: غير نشط"));

  if (receivedPendingNotifications) {
    console.log(chalk.yellow("في انتظار رسائل جديدة..."));
  }

  const error = lastDisconnect?.error?.output;
  if (error?.payload) {
    if (error.statusCode === 401) {
      console.log(chalk.red("تم تسجيل الخروج من الجلسة. جارٍ إعادة إنشاء الجلسة..."));
      fs.rmSync("./sessions", { recursive: true, force: true });
      parentPort.postMessage("restart");
      return;
    } else if (error.statusCode === 403) {
      console.log(chalk.red("تم حظر حساب واتساب"));
      process.exit(0);
    } else if (error.statusCode === 515) {
      console.log(chalk.yellow("إعادة التشغيل مطلوبة، جارٍ إعادة التشغيل..."));
    } else if (error.statusCode === 428) {
      console.log(chalk.yellow("انقطع الاتصال، جارٍ إعادة التشغيل..."));
    } else if (error.statusCode === 408) {
      console.log(chalk.yellow("انتهت مهلة الاتصال، جارٍ إعادة التشغيل..."));
    } else {
      console.log(chalk.red(error.payload.message));
    }
    await global.reloadHandler(true);
  }

  if (!global.db.data) await global.loadDatabase();
}

// ======== إعادة تحميل المعالج ========
let isInit = true;
let handler = await import("./handler.js");

global.reloadHandler = async function (restartConn = false) {
  try {
    const newHandler = await import("./handler.js?update=" + Date.now()).catch(console.error);
    if (Object.keys(newHandler || {}).length) handler = newHandler;
  } catch (e) {
    console.error(e);
  }

  if (restartConn) {
    const chats = global.conn.chats;
    try { global.conn.ws.close(); } catch {}
    conn.ev.removeAllListeners();
    global.conn = makeWASocket(connectionOptions, { chats });
    isInit = true;
  }

  if (!isInit) {
    conn.ev.off("messages.upsert", conn.handler);
    conn.ev.off("group-participants.update", conn.participantsUpdate);
    conn.ev.off("groups.update", conn.groupsUpdate);
    conn.ev.off("message.delete", conn.onDelete);
    conn.ev.off("connection.update", conn.connectionUpdate);
    conn.ev.off("creds.update", conn.credsUpdate);
  }

  // رسائل الترحيب والمغادرة - عادية بدون رموز وبدون تصميم
  conn.welcome = "أهلا بك @user في مجموعة @subject";
  conn.bye = "وداعا @user";
  conn.spromote = "@user أصبح الآن مشرفا";
  conn.sdemote = "@user لم يعد مشرفا";
  conn.sDesc = "تم تغيير وصف المجموعة إلى:\n@desc";
  conn.sSubject = "تم تغيير اسم المجموعة إلى:\n@subject";
  conn.sIcon = "تم تغيير صورة المجموعة";
  conn.sRevoke = "تم تغيير رابط المجموعة إلى:\n@revoke";

  conn.handler = handler.handler.bind(global.conn);
  conn.participantsUpdate = handler.participantsUpdate.bind(global.conn);
  conn.groupsUpdate = handler.groupsUpdate.bind(global.conn);
  conn.onDelete = handler.deleteUpdate.bind(global.conn);
  conn.connectionUpdate = connectionUpdate.bind(global.conn);
  conn.credsUpdate = saveCreds.bind(global.conn);

  conn.ev.on("call", async (calls) => {
    for (const call of calls) {
      const { id, from, status } = call;
      const settings = global.db.data.settings[conn.user.jid];
      if (status === "offer" && settings.anticall) {
        await conn.rejectCall(id, from);
        console.log("تم رفض مكالمة من", from);
      }
    }
  });

  conn.ev.on("messages.upsert", conn.handler);
  conn.ev.on("group-participants.update", conn.participantsUpdate);
  conn.ev.on("groups.update", conn.groupsUpdate);
  conn.ev.on("message.delete", conn.onDelete);
  conn.ev.on("connection.update", conn.connectionUpdate);
  conn.ev.on("creds.update", conn.credsUpdate);
  isInit = false;
  return true;
};

// ======== تحميل الإضافات ========
const pluginFolder = global.__dirname(join(__dirname, "./plugins/index"));
const pluginFilter = (filename) => /\.js$/.test(filename);
global.plugins = {};

async function filesInit() {
  for (let file of fs.readdirSync(pluginFolder).filter(pluginFilter)) {
    try {
      let filePath = global.__filename(join(pluginFolder, file));
      const plugin = await import(filePath);
      global.plugins[file] = plugin.default || plugin;
    } catch (e) {
      conn.logger.error("فشل تحميل الإضافة " + file + ": " + e);
      delete global.plugins[file];
    }
  }
}
filesInit().then(() => console.log(`تم تحميل ${Object.keys(global.plugins).length} إضافة بنجاح - ${BOT_NAME}`)).catch(console.error);

global.reload = async (_event, filename) => {
  if (pluginFilter(filename)) {
    let filePath = global.__filename(join(pluginFolder, filename), true);
    if (filename in global.plugins) {
      if (fs.existsSync(filePath)) {
        conn.logger.info("إعادة تحميل الإضافة '" + filename + "'");
      } else {
        conn.logger.warn("تم حذف الإضافة '" + filename + "'");
        return delete global.plugins[filename];
      }
    } else {
      conn.logger.info("تحميل إضافة جديدة '" + filename + "'");
    }
    let err = syntaxError(fs.readFileSync(filePath), filename, { sourceType: "module", allowAwaitOutsideFunction: true });
    if (err) {
      conn.logger.error("خطأ في بناء الإضافة '" + filename + "'\n" + format(err));
    } else {
      try {
        const plugin = await import(global.__filename(filePath) + "?update=" + Date.now());
        global.plugins[filename] = plugin.default || plugin;
      } catch (e) {
        conn.logger.error("خطأ في تحميل الإضافة '" + filename + "'\n" + format(e) + "'");
      } finally {
        global.plugins = Object.fromEntries(Object.entries(global.plugins).sort(([a], [b]) => a.localeCompare(b)));
      }
    }
  }
};
Object.freeze(global.reload);
fs.watch(pluginFolder, global.reload);
await global.reloadHandler();

// ======== فحص الأدوات المساعدة ========
async function quickTest() {
  let results = await Promise.all([spawn("ffmpeg"), spawn("ffprobe"), spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-filter_complex", "color", "-frames:v", "1", "-f", "webp", "-"]), spawn("convert"), spawn("magick"), spawn("gm"), spawn("find", ["--version"])].map(proc => {
    return Promise.race([new Promise(resolve => {
      proc.on("close", code => resolve(code !== 127));
    }), new Promise(resolve => {
      proc.on("error", () => resolve(false));
    })]);
  }));
  let [ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm, find] = results;
  let support = global.support = { ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm, find };
  Object.freeze(global.support);
  if (!support.ffmpeg) conn.logger.warn("يرجى تثبيت ffmpeg لإرسال مقاطع الفيديو (apt install ffmpeg)");
  if (support.ffmpeg && !support.ffmpegWebp) conn.logger.warn("قد لا تعمل الملصقات المتحركة دون دعم libwebp في ffmpeg");
  if (!support.convert && !support.magick && !support.gm) conn.logger.warn("قد لا تعمل الملصقات دون تثبيت imagemagick");
}
quickTest().then(() => conn.logger.info("تم إتمام الفحص السريع")).catch(console.error);

// ======== إغلاق قاعدة البيانات ========
function closeDB() {
  try {
    global.db.sqlite.close();
    console.log("تم إغلاق قاعدة البيانات");
  } catch (e) {
    console.error(e);
  }
}
process.on("uncaughtException", console.error);
process.on("exit", closeDB);
process.on("SIGINT", closeDB);
process.on("SIGTERM", closeDB);
