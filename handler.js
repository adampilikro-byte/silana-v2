/**
 * 𝗝𝗜𝗧𝗢𝗦𝗦𝗔 𝗕𝗢𝗧 - المعالج الاحترافي
 * النسخة الاحترافية v2.0
 * 
 * المميزات:
 * - الحماية من الرسائل المزعجة
 * - نظام الانتظار بين الأوامر
 * - معالجة احترافية للأخطاء
 * - أداء أسرع واستقرار أكبر
 * - رسائل باللغة العربية الفصحى والإنجليزية
 */

import { smsg } from './lib/simple.js';
import { format } from 'util';
import { fileURLToPath } from 'url';
import path from 'path';
import { unwatchFile, watchFile } from 'fs';
import chalk from 'chalk';

// ======== إعدادات 𝗝𝗜𝗧𝗢𝗦𝗦𝗔 𝗕𝗢𝗧 ========
const BOT_NAME = '𝗝𝗜𝗧𝗢𝗦𝗦𝗔 𝗕𝗢𝗧'
const BOT_VERSION = 'v2.0 PRO'
const COOLDOWN_TIME = 1500 // مدة الانتظار بين كل أمر وآخر: 1.5 ثانية
const MAX_COMMANDS_PER_MIN = 15 // أقصى عدد للأوامر في الدقيقة الواحدة
// ====================================

// ذاكرة مؤقتة للحماية من الرسائل المزعجة
const userCooldown = new Map()
const userSpam = new Map()

// تنظيف الذاكرة كل خمس دقائق
setInterval(() => {
    let now = Date.now()
    for (let [jid, time] of userCooldown) {
        if (now - time > 60000) userCooldown.delete(jid)
    }
    for (let [jid, data] of userSpam) {
        if (now - data.last > 60000) userSpam.delete(jid)
    }
}, 5 * 60 * 1000)

/**
 * فحص الرسائل المزعجة - هل يرسل المستخدم عدداً كبيراً من الرسائل؟
 */
function checkSpam(sender) {
    let now = Date.now()
    let data = userSpam.get(sender) || { count: 0, last: now, warned: false }
    
    if (now - data.last > 60000) {
        data = { count: 0, last: now, warned: false }
    }
    
    data.count++
    data.last = now
    userSpam.set(sender, data)
    
    if (data.count > MAX_COMMANDS_PER_MIN) {
        return true
    }
    return false
}

/**
 * فحص مدة الانتظار
 */
function checkCooldown(sender) {
    let now = Date.now()
    let last = userCooldown.get(sender) || 0
    if (now - last < COOLDOWN_TIME) return true
    userCooldown.set(sender, now)
    return false
}

/**
 * معالجة الرسائل الواردة
 */
export async function handler(chatUpdate) {
    if (!chatUpdate) return
    const conn = this
    
    try {
        conn.pushMessage(chatUpdate.messages).catch(() => {})
        let m = chatUpdate.messages[chatUpdate.messages.length - 1]
        if (!m) return
        if (global.db.data == null) await global.loadDatabase()

        m = smsg(conn, m) || m
        if (!m) return
        m.exp = 0
        m.limit = false

        if (m.sender?.endsWith('@broadcast') || m.sender?.endsWith('@newsletter')) return

        await (await import(`./lib/database.js?v=${Date.now()}`)).default(m, conn)

        if (typeof m.text !== 'string') m.text = ''

        // ===== تحديد الصلاحيات =====
        const isROwner = [conn.decodeJid(conn.user.id), ...global.owner.map(([number]) => number)]
            .map(v => v.replace(/[^0-9]/g, ''))
            .includes(m.sender.replace(/[^0-9]/g, ''))
        const isOwner = isROwner || m.fromMe
        const isPrems = isROwner || (global.db.data.users[m.sender]?.premiumTime || 0) > 0

        let settings = global.db.data.settings[conn.user.jid] || {}
        if (settings.gconly && !m.isGroup && !isOwner && !isPrems) return
        if (!settings.public && !isOwner && !m.fromMe) return

        if (m.isBaileys) return

        // ===== الحماية من الرسائل المزعجة =====
        if (!isOwner && checkSpam(m.sender)) {
            let spamData = userSpam.get(m.sender)
            if (!spamData.warned) {
                spamData.warned = true
                await conn.reply(m.chat, `⚠️ *${BOT_NAME}*\n\nتمهل قليلاً! أنت ترسل عدداً كبيراً من الرسائل.\nانتظر لحظة ثم حاول مرة أخرى.`, m)
            }
            return
        }

        m.exp += Math.ceil(Math.random() * 10)

        let usedPrefix
        let _user = global.db.data?.users?.[m.sender] || {}

        // ===== معلومات المجموعة =====
        const groupMetadata = (m.isGroup ? (conn.chats[m.chat]?.metadata || await conn.groupMetadata(m.chat).catch(() => null)) : {}) || {}
        const participants = (m.isGroup ? groupMetadata.participants : []) || []
        const user = (m.isGroup ? participants.find(u => conn.getJid(u.id) === m.sender) : {}) || {}
        const bot = (m.isGroup ? participants.find(u => conn.getJid(u.id) == conn.user.jid) : {}) || {}
        const isRAdmin = user?.admin == 'superadmin' || false
        const isAdmin = isRAdmin || user?.admin == 'admin' || false
        const isBotAdmin = bot?.admin || false

        const ___dirname = path.join(path.dirname(fileURLToPath(import.meta.url)), './plugins')

        for (let name in global.plugins) {
            let plugin = global.plugins[name]
            if (!plugin || plugin.disabled) continue
            const __filename = path.join(___dirname, name)

            if (typeof plugin.all === 'function') {
                try {
                    await plugin.all.call(conn, m, { chatUpdate, __dirname: ___dirname, __filename })
                } catch (e) {
                    console.error(chalk.red(`[خطأ في ALL] ${name}:`), e)
                    for (let [jid] of global.owner.filter(([n, _, isDev]) => isDev && n)) {
                        try {
                            let data = (await conn.onWhatsApp(jid))[0] || {}
                            if (data.exists) await conn.reply(data.jid, `*⚠️ الإضافة:* ${name}\n*👤 المرسل:* ${m.sender}\n*💬 المحادثة:* ${m.chat}\n*💻 الأمر:* ${m.text}\n\n\`\`\`${format(e)}\`\`\``.trim(), m)
                        } catch {}
                    }
                }
            }

            if (plugin.tags && plugin.tags.includes('admin')) continue

            const str2Regex = (str) => str.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&')
            let _prefix = plugin.customPrefix ? plugin.customPrefix : conn.prefix ? conn.prefix : global.prefix
            let match = (
                _prefix instanceof RegExp ? [[_prefix.exec(m.text), _prefix]]
                : Array.isArray(_prefix) ? _prefix.map(p => {
                    let re = p instanceof RegExp ? p : new RegExp(str2Regex(p))
                    return [re.exec(m.text), re]
                })
                : typeof _prefix === 'string' ? [[new RegExp(str2Regex(_prefix)).exec(m.text), new RegExp(str2Regex(_prefix))]]
                : [[[], new RegExp()]]
            ).find(p => p[1])

            if (typeof plugin.before === 'function') {
                if (await plugin.before.call(conn, m, {
                    match, conn, participants, groupMetadata, user, bot,
                    isROwner, isOwner, isRAdmin, isAdmin, isBotAdmin, isPrems,
                    chatUpdate, __dirname: ___dirname, __filename
                })) continue
            }

            if (typeof plugin !== 'function') continue
            if ((usedPrefix = (match[0] || '')[0])) {
                let noPrefix = m.text.replace(usedPrefix, '')
                let [command, ...args] = noPrefix.trim().split` `.filter(v => v)
                args = args || []
                let _args = noPrefix.trim().split` `.slice(1)
                let text = _args.join` `
                command = (command || '').toLowerCase()

                let fail = plugin.fail || global.dfail
                let isAccept = plugin.command instanceof RegExp ? plugin.command.test(command)
                    : Array.isArray(plugin.command) ? plugin.command.some(cmd => cmd instanceof RegExp ? cmd.test(command) : cmd === command)
                    : typeof plugin.command === 'string' ? plugin.command === command
                    : false

                if (!isAccept) continue
                m.plugin = name

                if (!isOwner && !isPrems && checkCooldown(m.sender)) continue

                if (!isOwner) {
                    let chat = global.db.data.chats[m.chat]
                    if (name != 'tools-delete.js' && chat?.isBanned) return
                }

                if (plugin.rowner && plugin.owner && !(isROwner || isOwner)) { fail('owner', m, conn); continue }
                if (plugin.rowner && !isROwner) { fail('rowner', m, conn); continue }
                if (plugin.owner && !isOwner) { fail('owner', m, conn); continue }
                if (plugin.premium && !isPrems) { fail('premium', m, conn); continue }
                if (plugin.group && !m.isGroup) { fail('group', m, conn); continue }
                else if (plugin.botAdmin && !isBotAdmin) { fail('botAdmin', m, conn); continue }
                else if (plugin.admin && !isAdmin) { fail('admin', m, conn); continue }
                if (plugin.private && m.isGroup) { fail('private', m, conn); continue }
                if (plugin.register == true && _user.registered == false) { fail('unreg', m, conn); continue }

                m.isCommand = true
                let xp = 'exp' in plugin ? parseInt(plugin.exp) : 17
                if (xp > 200) m.reply('تمهل -_-')
                else m.exp += xp

                if (!isPrems && plugin.limit && (global.db.data.users[m.sender]?.limit || 0) < plugin.limit * 1) {
                    conn.reply(m.chat, `❗ *${BOT_NAME}*\n\nلقد انتهى الحد المسموح به لديك، يمكنك الشراء من المطور\nاكتب *${usedPrefix}buy limit*`, m)
                    continue
                }

                if (plugin.level > (_user?.level || 0)) {
                    conn.reply(m.chat, `💬 *${BOT_NAME}*\n\nتحتاج إلى المستوى ${plugin.level} لاستخدام هذا الأمر\n*مستواك الحالي:* ${_user?.level || 0} 📊`, m)
                    continue
                }

                let extra = {
                    match, usedPrefix, noPrefix, _args, args, command, text,
                    conn, participants, groupMetadata, user, bot,
                    isROwner, isOwner, isRAdmin, isAdmin, isBotAdmin, isPrems,
                    chatUpdate, __dirname: ___dirname, __filename
                }

                try {
                    await plugin.call(conn, m, extra)
                    if (!isPrems) m.limit = m.limit || plugin.limit || false
                } catch (e) {
                    m.error = e
                    console.error(chalk.red(`[خطأ في الإضافة] ${m.plugin}:`), e)
                    if (e) {
                        let textErr = format(e)
                        if (e.name) {
                            for (let [jid] of global.owner.filter(([n, _, isDev]) => isDev && n)) {
                                try {
                                    let data = (await conn.onWhatsApp(jid))[0] || {}
                                    if (data.exists) await conn.reply(data.jid, `*🗂️ الإضافة:* ${m.plugin}\n*👤 المرسل:* ${m.sender}\n*💬 المحادثة:* ${m.chat}\n*💻 الأمر:* ${usedPrefix}${command} ${args.join(' ')}\n📄 *سجل الخطأ:*\n\n\`\`\`${textErr}\`\`\``.trim(), m)
                                } catch {}
                            }
                        }
                        m.reply(`❌ *${BOT_NAME} - حدث خطأ*\n\n\`\`\`${textErr.slice(0, 1000)}\`\`\``)
                    }
                } finally {
                    if (typeof plugin.after === 'function') {
                        try { await plugin.after.call(conn, m, extra) } catch (e) { console.error(e) }
                    }
                    if (m.limit) m.reply(`تم استخدام +${m.limit} من الحد المسموح به ✔️`)
                }
                break
            }
        }
    } catch (e) {
        console.error(chalk.red(`[خطأ في المعالج]`), e)
    } finally {
        try {
            let stats = global.db.data?.stats || {}
            if (typeof m !== 'undefined' && m) {
                let user
                if (m.sender && (user = global.db.data.users[m.sender])) {
                    user.exp += Number(m.exp || 0)
                    user.limit -= Number(m.limit || 0)
                }
                if (m.plugin) {
                    const now = Date.now()
                    stats[m.plugin] = { total: 0, success: 0, last: 0, lastSuccess: 0, ...stats[m.plugin] }
                    stats[m.plugin].total++
                    stats[m.plugin].last = now
                    if (!m.error) {
                        stats[m.plugin].success++
                        stats[m.plugin].lastSuccess = now
                    }
                }
                try {
                    await (await import(`./lib/print.js`)).default(m, conn)
                } catch (e) { console.log(e) }

                if (global.db.data.settings[conn.user.jid]?.autoread) {
                    await conn.readMessages([m.key]).catch(() => {})
                }
            }
        } catch (e) {
            console.error(chalk.red('[خطأ في الحفظ]'), e)
        }
    }
}

/**
 * معالجة دخول وخروج الأعضاء - رسالة ترحيب احترافية
 */
export async function participantsUpdate({ id, participants, action, simulate = false }) {
    if (this.isInit && !simulate) return
    if (global.db.data == null) await global.loadDatabase()
    const conn = this
    let chat = global.db.data.chats[id] || {}
    let text = ''
    const groupMetadata = (conn.chats[id]?.metadata || await conn.groupMetadata(id).catch(() => null)) || {}

    switch (action) {
        case 'add':
        case 'remove':
            if (chat.welcome) {
                for (let user of participants) {
                    try {
                        user = conn.getJid(user?.phoneNumber || user.id)
                        const pp = await conn.profilePictureUrl(user, 'image').catch(() => null)
                        text = (action === 'add' ? chat.sWelcome || conn.welcome || 'أهلاً بك، @user!' : chat.sBye || conn.bye || 'وداعاً، @user!')
                            .replace('@user', `@${user.split('@')[0]}`)
                            .replace('@subject', conn.getName(id))
                            .replace('@desc', groupMetadata.desc || '')
                        
                        await conn.sendMessage(id, {
                            text: `*${BOT_NAME} ${action === 'add' ? '💌 ترحيب' : '🐾 وداع'}*\n\n${text}`,
                            mentions: [user],
                            contextInfo: pp ? { externalAdReply: { title: BOT_NAME, body: action === 'add' ? 'مرحباً بك في المجموعة' : 'نتمنى أن نراك مرة أخرى', thumbnailUrl: pp, sourceUrl: 'https://whatsapp.com/channel/0029VaX4b6J7DAWqt3Hhu01A', mediaType: 1 } } : {}
                        })
                    } catch (e) { console.error(e) }
                }
            }
            break

        case 'promote':
        case 'demote':
            for (let users of participants) {
                try {
                    let user = conn.getJid(users?.phoneNumber || users.id)
                    text = (action === 'promote' ? chat.sPromote || conn.spromote || '@user ```أصبح الآن مشرفاً```' : chat.sDemote || conn.sdemote || '@user ```لم يعد مشرفاً```')
                        .replace('@user', '@' + user.split('@')[0])
                        .replace('@subject', conn.getName(id))
                        .replace('@desc', groupMetadata.desc || '')
                    if (chat.detect) await conn.sendMessage(id, { text, mentions: conn.parseMention(text) })
                } catch (e) { console.error(e) }
            }
            break
    }
}

/**
 * معالجة تحديثات المجموعات
 */
export async function groupsUpdate(groupsUpdate) {
    const conn = this
    for (const groupUpdate of groupsUpdate) {
        const id = groupUpdate.id
        if (!id) continue
        let chats = global.db.data.chats[id], text = ''
        if (!chats?.detect) continue
        if (groupUpdate.desc) text = (chats.sDesc || conn.sDesc || '```تم تغيير وصف المجموعة إلى```\n@desc').replace('@desc', groupUpdate.desc)
        if (groupUpdate.subject) text = (chats.sSubject || conn.sSubject || '```تم تغيير اسم المجموعة إلى```\n@subject').replace('@subject', groupUpdate.subject)
        if (groupUpdate.icon) text = (chats.sIcon || conn.sIcon || '```تم تغيير صورة المجموعة```').replace('@icon', groupUpdate.icon)
        if (groupUpdate.revoke) text = (chats.sRevoke || conn.sRevoke || '```تم تغيير رابط المجموعة إلى```\n@revoke').replace('@revoke', groupUpdate.revoke)
        if (!text) continue
        await conn.sendMessage(id, { text, mentions: conn.parseMention(text) })
    }
}

/**
 * منع حذف الرسائل
 */
export async function deleteUpdate(message) {
    try {
        const conn = this
        const { fromMe, id, participant } = message
        if (fromMe) return
        let msg = conn.serializeM(conn.loadMessage(id))
        if (!msg) return
        let chat = global.db.data.chats[msg.chat]
        if (!chat?.delete) return
        await conn.reply(
            msg.chat,
            `*${BOT_NAME} - منع الحذف 🗑️*\n\nتم رصد @${participant.split`@`[0]} قام بحذف رسالة\nلإيقاف هذه الميزة، اكتب\n*.enable delete*`.trim(),
            msg, { mentions: [participant] }
        )
        conn.copyNForward(msg.chat, msg).catch(e => console.log(e, msg))
    } catch (e) { console.error(e) }
}

// ===== رسائل الخطأ الاحترافية =====
global.dfail = (type, m, conn) => {
    let msg = {
        rowner: `👑 *${BOT_NAME} - خاص بالمطور فقط*\n\nهذا الأمر مخصص لمطور البوت فقط\nThis command is for the bot developer only`,
        owner: `👑 *${BOT_NAME} - خاص بالمالك فقط*\n\nهذا الأمر مخصص لمالك البوت فقط\nThis command is for the bot owner only`,
        premium: `💎 *${BOT_NAME} - خاص بالمميزين فقط*\n\nهذا الأمر مخصص للمستخدمين المميزين فقط\nThis command is for premium users only`,
        group: `👥 *${BOT_NAME} - خاص بالمجموعات فقط*\n\nهذا الأمر يعمل داخل المجموعات فقط\nThis command can only be used in groups`,
        private: `💬 *${BOT_NAME} - خاص بالمحادثة الخاصة فقط*\n\nهذا الأمر يعمل في المحادثة الخاصة فقط\nThis command can only be used in private chat`,
        admin: `🛡️ *${BOT_NAME} - خاص بالمشرفين فقط*\n\nهذا الأمر مخصص لمشرفي المجموعة فقط\nThis command is for group admins only`,
        botAdmin: `🤖 *${BOT_NAME} - يجب أن يكون البوت مشرفاً*\n\nهذا الأمر يتطلب أن يكون البوت مشرفاً\nThis command requires the bot to be an admin`,
        unreg: `👋 *أهلاً بك في ${BOT_NAME}!*\n\nيجب عليك التسجيل في قاعدة بيانات البوت أولاً\nاكتب *.daftar الاسم.العمر* للتسجيل\n\nYou need to register first\nWrite .daftar Name.age to register`,
        restrict: `⛔ *${BOT_NAME}*\n\nهذه الميزة غير مفعّلة في هذه المحادثة\nThis feature has not been activated in this chat`,
    }[type]
    if (msg) return conn.reply(m.chat, msg, m)
}

// إعادة التحميل التلقائي
let file = global.__filename(import.meta.url, true)
watchFile(file, async () => {
    unwatchFile(file)
    console.log(chalk.greenBright(`[𝗝𝗜𝗧𝗢𝗦𝗦𝗔 𝗕𝗢𝗧] تم تحديث الملف 'handler.js' - ${BOT_VERSION}`))
    if (global.reloadHandler) console.log(await global.reloadHandler())
})
