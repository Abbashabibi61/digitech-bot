"""آداپتورهای پیام‌رسان: همه را به یک شکل واحد تبدیل می‌کند.
رویدادها: ("msg", chat, user, text, has_file, msg_id) یا ("btn", chat, user, data)
"""
import os, time, json, requests

class BotAPI:  # تلگرام و بله (API یکسان)
    def __init__(self, name, base):
        self.name, self.base, self.offset, self.files = name, base, 0, {}
    def call(self, method, **p):
        try: return requests.post(self.base + method, json=p, timeout=60).json()
        except Exception as e: print(self.name, method, e); return {}
    def send(self, chat, text, buttons=None):
        p = {"chat_id": chat, "text": text}
        if buttons:
            p["reply_markup"] = {"inline_keyboard": [[{"text": t, "callback_data": d} for t, d in row] for row in buttons]}
        self.call("sendMessage", **p)
    def send_photo(self, chat, png, caption="", buttons=None):
        data = {"chat_id": chat, "caption": caption[:1000]}
        if buttons:
            data["reply_markup"] = json.dumps({"inline_keyboard": [[{"text": t, "callback_data": d} for t, d in row] for row in buttons]}, ensure_ascii=False)
        try:
            r = requests.post(self.base + "sendPhoto", data=data, files={"photo": ("invoice.png", png, "image/png")}, timeout=60).json()
            return bool(r.get("ok"))
        except Exception as e: print(self.name, "sendPhoto", e); return False
    def send_document(self, chat, data, filename, caption=""):
        try:
            r = requests.post(self.base + "sendDocument", data={"chat_id": chat, "caption": caption[:1000]},
                              files={"document": (filename, data)}, timeout=120).json()
            return bool(r.get("ok"))
        except Exception as e: print(self.name, "sendDocument", e); return False
    def download(self, chat, msg_id):
        fid = self.files.get((str(chat), msg_id))
        if not fid: return None
        path = (self.call("getFile", file_id=fid).get("result") or {}).get("file_path")
        if not path: return None
        try: return requests.get(self.base.replace("/bot", "/file/bot", 1) + path, timeout=120).content
        except Exception as e: print(self.name, "download", e); return None
    def forward(self, to, from_chat, msg_id):
        r = self.call("copyMessage", chat_id=to, from_chat_id=from_chat, message_id=msg_id)
        if not r.get("ok"): r = self.call("forwardMessage", chat_id=to, from_chat_id=from_chat, message_id=msg_id)
        return (r.get("result") or {}).get("message_id")
    def delete(self, chat, msg_id):
        return bool(self.call("deleteMessage", chat_id=chat, message_id=msg_id).get("ok"))
    def poll(self):
        r = self.call("getUpdates", offset=self.offset, timeout=30)
        if not r: time.sleep(3)
        for u in r.get("result", []):
            self.offset = u["update_id"] + 1
            if "message" in u:
                m = u["message"]
                f = (m.get("photo") or [None])[-1] or m.get("document")
                if f: self.files[(str(m["chat"]["id"]), m["message_id"])] = f.get("file_id")
                yield ("msg", m["chat"]["id"], m["from"]["id"], m.get("text", "") or m.get("caption", ""),
                       any(k in m for k in ("photo", "document")), m["message_id"])
            elif "callback_query" in u:
                q = u["callback_query"]; self.call("answerCallbackQuery", callback_query_id=q["id"])
                yield ("btn", q["message"]["chat"]["id"], q["from"]["id"], q.get("data", ""))

class Rubika:
    """روبیکا: دکمه‌های شیشه‌ای فقط با وب‌هوک کار می‌کنند، پس از کیبورد پایین چت (chat_keypad) استفاده می‌شود."""
    def __init__(self, token):
        self.name, self.base = "rubika", f"https://botapi.rubika.ir/v3/{token}/"
        self.offset, self.started, self.keys, self.files = None, time.time() - 5, {}, {}
        self.kfile = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rubika_keys.json")
        try: self.allkeys = json.load(open(self.kfile, encoding="utf-8"))
        except Exception: self.allkeys = {}
    def _remember(self, chat, buttons):
        m = {t: d for row in buttons for t, d in row}
        self.keys[chat] = m
        if any(self.allkeys.get(t) != d for t, d in m.items()):
            self.allkeys.update(m)
            try: json.dump(self.allkeys, open(self.kfile, "w", encoding="utf-8"), ensure_ascii=False)
            except Exception: pass
    def call(self, method, **p):
        try:
            r = requests.post(self.base + method, json=p, timeout=30).json()
            return r.get("data", {}) if r.get("status") == "OK" else {}
        except Exception as e: print("rubika", method, e); return {}
    def send(self, chat, text, buttons=None):
        p = {"chat_id": chat, "text": text}
        if buttons:
            self._remember(chat, buttons)
            p["chat_keypad"] = {"rows": [{"buttons": [{"id": d[:60], "type": "Simple", "button_text": t} for t, d in row]} for row in buttons],
                                "resize_keyboard": True, "one_time_keyboard": False}
            p["chat_keypad_type"] = "New"
        self.call("sendMessage", **p)
    def send_photo(self, chat, png, caption="", buttons=None):
        try:
            up = self.call("requestSendFile", type="Image").get("upload_url")
            if not up: return False
            r = requests.post(up, files={"file": ("invoice.png", png, "image/png")}, timeout=60).json()
            fid = (r.get("data") or {}).get("file_id")
            if not fid: return False
            p = {"chat_id": chat, "file_id": fid, "text": caption}
            if buttons:
                self._remember(chat, buttons)
                p["chat_keypad"] = {"rows": [{"buttons": [{"id": d[:60], "type": "Simple", "button_text": t} for t, d in row]} for row in buttons],
                                    "resize_keyboard": True, "one_time_keyboard": False}
                p["chat_keypad_type"] = "New"
            return bool(self.call("sendFile", **p).get("message_id"))
        except Exception as e: print("rubika sendFile", e); return False
    def send_document(self, chat, data, filename, caption=""):
        try:
            up = self.call("requestSendFile", type="File").get("upload_url")
            if not up: return False
            r = requests.post(up, files={"file": (filename, data)}, timeout=120).json()
            fid = (r.get("data") or {}).get("file_id")
            return bool(fid and self.call("sendFile", chat_id=chat, file_id=fid, text=caption).get("message_id"))
        except Exception as e: print("rubika sendDocument", e); return False
    def download(self, chat, msg_id):
        fid = self.files.get((str(chat), msg_id))
        url = self.call("getFile", file_id=fid).get("download_url") if fid else None
        if not url: return None
        try: return requests.get(url, timeout=120).content
        except Exception as e: print("rubika download", e); return None
    def forward(self, to, from_chat, msg_id):
        return self.call("forwardMessage", from_chat_id=from_chat, message_id=msg_id, to_chat_id=to).get("new_message_id")
    def delete(self, chat, msg_id):
        try:
            r = requests.post(self.base + "deleteMessage", json={"chat_id": chat, "message_id": msg_id}, timeout=30).json()
            return r.get("status") == "OK"
        except Exception: return False
    def poll(self):
        p = {"limit": 50}
        if self.offset: p["offset_id"] = self.offset
        r = self.call("getUpdates", **p)
        if r.get("next_offset_id"): self.offset = r["next_offset_id"]
        got = False
        for u in r.get("updates", []):
            if u.get("type") != "NewMessage": continue
            m = u.get("new_message") or {}
            if m.get("sender_type") == "Bot": continue
            if int(m.get("time", 0) or 0) and int(m["time"]) < self.started: continue
            got = True; chat = u["chat_id"]; text = m.get("text", "") or ""
            if m.get("file"): self.files[(str(chat), m["message_id"])] = m["file"].get("file_id")
            bid = (m.get("aux_data") or {}).get("button_id")
            data = self.keys.get(chat, {}).get(text) or self.allkeys.get(text)
            if data or bid:
                yield ("btn", chat, chat, data or bid)
            else:
                yield ("msg", chat, chat, text, bool(m.get("file")), m["message_id"])
        if not got: time.sleep(1.5)
