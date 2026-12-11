<h1 align="center">🎥 Projector Control</h1>

<p align="center">
  🌐 <a href="#english">English</a> | 🇹🇭 <a href="#thai">ภาษาไทย</a>
</p>

---

<a name="english"></a>
## 🇬🇧 English

<p align="center">
  <strong>Multi-Monitor Media Presentation Application</strong><br>
  A reliable desktop solution for synchronized multi-video playback across multiple displays and projectors.
</p>

### 🌟 Features
- 🖥️ **Multi-Monitor Support:** Seamlessly separate the control panel from the projector display windows.
- ⏱️ **Synchronized Playback:** Powered by `SyncManager`, ensuring precise synchronization of play, pause, seek, and volume across multiple video elements simultaneously.
- 📑 **Playlist Management:** Easily queue and manage your media sequences.
- 🚀 **Desktop Native:** Built with Electron for high performance on desktop environments.

### Image Slideshow

Use the **คลังสื่อ** (Library) menu and **Add** to store media references. Click **+ สไลด์** beside an image to add it to the separate **สไลด์โชว์** (Slideshow) menu, then arrange that list by dragging. Both lists persist across app restarts; original files must remain at their saved locations. Removing an entry from one list does not remove it from the other or delete the original file.

Set seconds per image and repeat, then click **เล่นภาพต่อเนื่อง** to send the slideshow directly to Live. Only PNG/JPEG/GIF/WebP files are played. Fade time is added to the interval. Stop leaves the latest image on screen; Emergency Hold returns to standby. Slideshow list edits apply on the next start.

Run regression checks with `node tests/slideshow.cjs` and `node tests/library.cjs`.

### YouTube links

Paste a YouTube link into the box under **คลังสื่อ** (or press Ctrl+V anywhere in the media console). Any link form works (`watch?v=`, `youtu.be`, `shorts`, `embed`, `live`, with `t=` start time); it is stored as `https://www.youtube.com/watch?v=<id>[&t=<s>]` with the video title. Hold shows the thumbnail; Go Live plays it on the projector with sound, and the Live bar gets play/pause, seek and volume. Hold (`B`), Loop and Fade work as for files.

YouTube refuses embeds from `file://` pages (error 152/153), so `main.js` serves `src/yt-player.html` from a local web server opened as `http://localhost:<port>` (loopback only, random port, this one page only; not `127.0.0.1`, because YouTube refuses music-label videos with error 150 on bare-IP sites) and the display window shows it in an iframe using the official IFrame Player API. Needs internet at play time; YouTube may show ads or its own title/"More videos" overlay while paused, and some owners block playback outside YouTube (the control panel shows the reason). Tests: `node tests/youtube.cjs`.

The Hold/standby screen no longer shows any text.

### Transitions, on-screen text, countdown/clock, audio meter (OBS-style)

- **Transition** (Live options bar, next to the seconds box): `Fade ผ่านจอดำ` (fade through black, the original behaviour and default) · `Fade ซ้อนภาพ` (cross-fade) · `Slide` · `Swipe` · `Cut`. Fade/slide/swipe draw a still of the outgoing picture on a canvas (`#transitionShot`) and animate it with the media layer (`#mediaLayer`) using the Web Animations API. A YouTube picture cannot be captured (cross-origin), so leaving YouTube always fades through black. Saved in settings; re-sent when the projector window is reopened (`DISPLAY_READY`).
- **ข้อความและนาฬิกาบนจอ** card (below the control room): text / lower third (main + optional second line, lower bar or centre) and countdown (minutes/seconds, start/pause/reset, red blinking 00:00) or clock, full screen or top-right corner, each with an optional line above the digits (kept per mode). Fields are drafts: the projector changes only on **แสดงบนจอ/อัปเดตบนจอ**, start/pause/reset or **ซ่อน**. Overlays sit above Standby (so a countdown can run on the empty screen) and below the lucky wheel; Standby hides them all, Go Live hides a full-screen timer. The control panel owns the state (`OVERLAY_TEXT` / `OVERLAY_TIMER`, `src/components/OverlayPanel.js`); the projector only draws (`src/overlay-display.js`).
- **เสียงออก** meter + **ปิดเสียง** (`M`): files are heard from the control window's live player (the projector copy is muted), so that element is measured through a Web Audio analyser (−60…0 dBFS; green to −20, yellow to −9, red above, peak hold). YouTube cannot be measured. Mute calls `webContents.setAudioMuted` on both windows (videos, YouTube, lucky-draw sounds); it is not kept between runs.
- **Live screen** shows what is on the projector: the image itself (also over a video kept playing with Keep Audio), the YouTube thumbnail with a state caption, the video player, or a message (Standby, wheel on screen). **Keep Audio** / **Loop** are toggle buttons that turn blue when on (keys `K` / `L`); the options bar stays one row by dropping the "ทรานสิชัน" text, then the transition icon, then the toggle texts on narrow cards. Main steps (**Hold** `S`, **Go Live** `Enter`) are large with their key; **Quick Live** and **บันทึกภาพหน้าจอเข้าคลัง** are small outlined buttons. Icons are one inline SVG set (`<symbol id="i-…">` at the top of `control.html`).
- Tests: `node tests/overlays.cjs`.

### Lucky Draw (จับรางวัล)

A prize-wheel for staff parties. Switch the header to **🎡 จับรางวัล** (a full page: registration · live preview of the stage wheel · winners; import/sounds/reset are under **⚙ ตั้งค่า**). Import the staff list (`.xlsx` or `.csv`, header `ชื่อ-นามสกุล` or `ชื่อ` + `นามสกุล`, optional `รหัส…` and `แผนก`), register people at the desk by typing two characters of a name or code, then **แสดงวงล้อบนจอ** and **หมุนวงล้อ**. The wheel shows coloured slices; the name under the pointer is shown large in the banner below.

- The winner is chosen in the control panel with `crypto.getRandomValues` among registered people who have not won yet, and recorded only when the wheel on the projector has stopped. Winners leave the wheel.
- Hold (`B`), Go Live or Switch Display during a spin cancels that spin; nothing is recorded.
- Sounds: built-in Web Audio sounds (tick per slice + fanfare) or your own audio files for the spin and the win. Files are played from their original location.
- Prizes (optional): **⚙ ตั้งค่า › รางวัล** holds prize names with quantities in draw order. The stage card has a **🎁 รางวัลที่จับ** selector (remaining count per prize, used-up prizes disabled, or "ไม่ระบุรางวัล"); when a prize runs out the next one with some left is selected. The stage banner shows the prize as the big line before the spin, in the label while spinning, and with the winner (`🎉 ผู้ได้รับ … 🎉`). Each winner is stored as `{ id, prizeId, prize, at }`; older saves (plain ids) still load. A prize somebody already won cannot be removed and its quantity cannot go below what was given.
- Data (names, registrations, winners, prizes, sound choices) is kept in the app's local storage and survives restarts. **เริ่มใหม่** clears registrations, winners and walk-ins but keeps the imported list and the prizes; **ล้างรายชื่อทั้งหมด** removes the whole list (with registrations and winners; prizes stay).
- **Export ผู้เข้าร่วมและผลรางวัล (.xlsx)** saves one file with three sheets: **ผู้เข้าร่วม** (summary: total · มา · ไม่มา · export time, then everyone with status มา / ไม่มา / มา (เพิ่มหน้างาน)), **ผู้ได้รางวัล** (ลำดับ · รางวัล · รหัส · ชื่อ-นามสกุล · แผนก · เวลา, in draw order) and **รางวัล** (ลำดับ · รางวัล · จำนวน · แจกแล้ว · เหลือ). The attendance sheet comes first, so the file still imports as a name list. Written by `lib/xlsx-writer.js` (no dependency; `buildXlsx(sheet)` or `buildXlsx({ sheets: [...] })`).
- **Importing that export restores the results**: the import reads every sheet (`readWorkbook` in `lib/sheet-reader.js`); when the file has the **ผู้ได้รางวัล** / **รางวัล** sheets (found by sheet name and header), `resultsFromSheets` + `LuckyStore.restoreResults` put back the prize list (replacing the current one; an empty prize sheet keeps it) and the winners with prize and time (to the minute). Winners are matched to the list by code, or by name when they have none (walk-ins); unmatched rows are skipped and counted. Drawing continues from the first prize with some left. A plain names file or a check-in file imports as before.
- Sample file: `samples/lucky-draw-names-sample.csv` (fake names). Tests: `node tests/luckydraw.cjs`, `node tests/sheet-reader.cjs` and `node tests/xlsx-writer.cjs`.

### Check-in program (ลงชื่อเข้างาน)

A separate small program for the registration desk, built from this repo (`registration-main.js` + `src/registration.*`, same data rules as the lucky draw page). It imports the name list, checks people in (search · walk-ins · undo), lists who came / who has not yet (filter buttons ทั้งหมด · มาแล้ว · ยังไม่มา under the search box while it is empty; typing always searches everyone), exports the attendance `.xlsx`, and clears (check-ins only / whole list). It keeps its own data folder (`%APPDATA%\projector-registration`) and needs no internet. The projector app imports that file and reads the `สถานะ` column, so everyone marked `มา` arrives already registered. Run with `npm run start:registration`, build with `npm run dist:registration` (→ `dist/registration/EventCheckin 1.0.0.exe`).

### 🛠️ Tech Stack
- **Framework:** [Electron](https://www.electronjs.org/) (Version 29+)
- **Frontend Core:** HTML5, CSS3, Vanilla JavaScript
- **Build Tool:** [electron-builder](https://www.electron.build/)

### 💻 Installation & Development

**Prerequisites:**
- [Node.js](https://nodejs.org/) (LTS recommended)

**Steps:**
1. Clone the repository or extract the project files.
2. Open a terminal and navigate to the project directory.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Run in development mode:
   ```bash
   npm start
   ```

### 📦 Building the Executable (.EXE)

**1. Portable App (No installation required)**
Generates an executable folder that can be run immediately.
```bash
npx electron-packager . "Projector Control" --platform=win32 --arch=x64 --out=dist --overwrite
```

**2. Setup Installer**
Generates a standard Windows setup installer.
```bash
npm run dist
```

> 📖 **Detailed Build Guide:** See [`HOW_BUILD_EXE.md`](HOW_BUILD_EXE.md)

---

<a name="thai"></a>
## 🇹🇭 ภาษาไทย

<p align="center">
  <strong>แอปพลิเคชันควบคุมการนำเสนอสื่อมัลติมีเดียแบบหลายหน้าจอ</strong><br>
  ทำงานด้วยระบบซิงค์เวลาของวิดีโอหลายตัวให้เล่นพร้อมกันอย่างแม่นยำ เพื่อใช้แสดงผลบนหน้าจอโปรเจคเตอร์หรือจอแสดงผลอื่นๆ
</p>

### 🌟 จุดเด่นของโปรเจกต์ (Features)
- 🖥️ **รองรับหลายหน้าจอ (Multi-Monitor):** แยกหน้าต่างควบคุม (Control Panel) และหน้าจอแสดงผล (Projector) ออกจากกันอย่างเป็นอิสระ เพื่อง่ายต่อการนำเสนองาน
- ⏱️ **เล่นวิดีโอซิงค์พร้อมกัน (Synchronized Playback):** มีระบบ `SyncManager` ควบคุมวิดีโอหลายตัวให้เล่น, หยุดพัก, ข้ามเวลา (Seek) และปรับระดับเสียงได้อย่างพร้อมเพรียงและแม่นยำ
- 📑 **ระบบจัดการคิว (Playlist Management):** จัดการเพลย์ลิสต์และลำดับการแสดงผลของสื่อมัลติมีเดียได้อย่างสะดวก
- 🚀 **แอปพลิเคชันบนเดสก์ท็อป (Desktop Native):** พัฒนาด้วย Electron เพื่อให้ทำงานได้อย่างเต็มประสิทธิภาพและเสถียรบนคอมพิวเตอร์

### ▶ วิดีโอ YouTube

ใช้ลิงก์ YouTube ได้เหมือนไฟล์วิดีโอ ต้องต่ออินเทอร์เน็ตตอนเล่น

1. วางลิงก์ในช่อง **วางลิงก์ YouTube แล้วกด Enter** ใต้หัวข้อคลังสื่อ (หรือกด Ctrl+V ที่หน้าควบคุมสื่อได้เลย) ใช้ได้ทุกแบบ เช่น ลิงก์จากปุ่มแชร์ (`youtu.be/...`), ลิงก์ในแถบที่อยู่ (`youtube.com/watch?v=...`), Shorts หรือลิงก์ที่มีเวลาเริ่ม (`?t=90`)
2. รายการจะขึ้นป้ายสีแดง **YouTube** พร้อมชื่อคลิป คลิกเลือกแล้วช่อง Hold จะแสดงภาพปกของคลิป
3. กด **ส่งขึ้นจอ** หรือ **Quick Live** คลิปจะเล่นบนจอเวทีพร้อมเสียง แถบล่างของช่อง Live มีปุ่ม ⏸/▶ แถบเลื่อนเวลา และปรับเสียง (กด Space ก็หยุด/เล่นได้)
4. **พักหน้าจอ (B)**, Loop และ Fade ใช้ได้เหมือนวิดีโอในเครื่อง

ข้อจำกัดของ YouTube ที่แอปเปลี่ยนไม่ได้: อาจมีโฆษณา · ตอนกดหยุดชั่วคราว YouTube จะขึ้นชื่อคลิปและ "More videos" บนจอ · บางคลิปเจ้าของไม่อนุญาตให้เล่นนอก YouTube (ช่อง Live จะบอกเหตุผล) · ถ้าคลิปมีคำบรรยายที่ YouTube เปิดให้เอง อาจขึ้นบนจอ

จอพัก (Hold/Standby) บนจอเวทีเป็นพื้นสีเข้มเฉย ๆ ไม่มีข้อความ

### 🎞️ ทรานสิชัน · ข้อความบนจอ · นับถอยหลัง/นาฬิกา · มิเตอร์เสียง (แบบ OBS)

**ทรานสิชัน** คือวิธีเปลี่ยนจากสื่อที่อยู่บนจอไปสื่อถัดไป เลือกที่แถบบนของช่อง Live (ข้างช่องวินาที)

| แบบ | บนจอเห็นอะไร |
|---|---|
| Fade ผ่านจอดำ (ค่าเริ่มต้น แบบเดิม) | ภาพเดิมมืดลงเป็นจอดำ แล้วภาพใหม่ค่อย ๆ ขึ้น |
| Fade ซ้อนภาพ | ภาพเดิมจางหายไปบนภาพใหม่ ไม่มีจอดำคั่น |
| Slide เลื่อน | ภาพเดิมเลื่อนออกทางซ้าย ภาพใหม่เลื่อนเข้าจากขวา |
| Swipe ปาดทับ | ภาพใหม่ปาดเข้าจากขวาทับภาพเดิม |
| Cut ตัดทันที | เปลี่ยนทันที ไม่มีเอฟเฟกต์ |

ช่องวินาทีข้าง ๆ คือเวลาที่ใช้เปลี่ยน แอปจำค่าที่เลือกไว้ ถ้าสื่อที่อยู่บนจอเป็น YouTube จะเปลี่ยนแบบผ่านจอดำเสมอ เพราะแอปจับภาพจาก YouTube ไม่ได้

**ข้อความและนาฬิกาบนจอ** (การ์ดใต้ "ควบคุมการแสดงผล") ซ้อนบนจอเวที อยู่ต่อแม้เปลี่ยนสื่อ ช่องกรอกเป็นแค่ร่าง จอเวทีเปลี่ยนเมื่อกดปุ่มเท่านั้น

- **ข้อความ / แถบชื่อ**: พิมพ์ข้อความหลัก (บรรทัดรองไม่ใส่ก็ได้) เลือก **แถบล่างจอ** (แถบชื่อแบบรายการทีวี) หรือ **กลางจอ** (ตัวใหญ่) แล้วกด **แสดงบนจอ** แก้ข้อความแล้วกด **อัปเดตบนจอ** หรือ Enter · **ซ่อน** เอาออก
- **นับถอยหลัง**: ตั้งนาที/วินาที ใส่ข้อความเหนือตัวเลข (เช่น "เริ่มงานใน") เลือก **เต็มจอ** หรือ **มุมขวาบน** → **แสดงบนจอ** → **▶ เริ่มนับ** (กดอีกครั้งหยุดชั่วคราว) · ครบเวลาตัวเลขเป็น 00:00 สีแดงกะพริบ · **↺ ตั้งใหม่** กลับไปเวลาที่ตั้งไว้ · แก้นาทีระหว่างนับยังไม่มีผลจนกว่าจะกดตั้งใหม่
- **นาฬิกา**: แสดงเวลาตอนนี้ ข้อความเหนือตัวเลขแยกจากของนับถอยหลัง
- กด **พักหน้าจอ (B)** แล้วข้อความและนาฬิกาหายทั้งหมด · กดส่งสื่อขึ้นจอระหว่างนับถอยหลังแบบเต็มจอ นาฬิกาจะหายเพื่อให้เห็นสื่อ (แบบมุมจอยังอยู่) · หน้าวงล้อจับรางวัลทับข้อความและนาฬิกา
- ใช้นับถอยหลังบนจอพักได้ เช่น ก่อนเริ่มงาน: กด B ก่อน แล้วค่อยแสดงนับถอยหลังเต็มจอ

**เสียงออก** (แถบใต้จอ Live) แสดงระดับเสียงที่กำลังออก สีเขียว = ปกติ เหลือง = ค่อนข้างดัง แดง = ดังเกิน (เสี่ยงแตก) ให้ลดเสียงที่แถบปรับเสียง (รูปลำโพง) ของช่อง Live · YouTube วัดระดับไม่ได้ (แถบจะว่าง)
**ปิดเสียง** (หรือกด `M`) ปิดเสียงทั้งโปรแกรมทันที ทั้งวิดีโอ YouTube และเสียงวงล้อ วิดีโอยังเล่นต่อ กดอีกครั้งเสียงกลับมา · เปิดโปรแกรมใหม่เสียงเปิดเสมอ

**ช่อง Live** แสดงสิ่งที่อยู่บนจอเวทีตอนนี้ ภาพนิ่งเห็นเป็นภาพ (เปิด Keep Audio ไว้ก็เห็นภาพ เสียงวิดีโอเดิมยังเล่นต่อ) YouTube เห็นภาพปกพร้อมสถานะมุมซ้ายล่าง วิดีโอเห็นวิดีโอ จอพักเห็นคำว่า No media playing

**Keep Audio** กับ **Loop** เป็นปุ่มกดเปิด/ปิด เปิดอยู่ = สีน้ำเงิน (กด `K` / `L` ก็ได้) · หน้าต่างแคบ ป้ายบางคำจะหายเหลือแต่ไอคอน เอาเมาส์ชี้เพื่อดูชื่อ

ปุ่มใหญ่คือขั้นหลัก **① เตรียมสื่อ · Hold** (`S`) และ **② ส่งขึ้นจอ · Go Live** (`Enter`) ปุ่มเล็กมีกรอบคือทางลัด **ส่งขึ้นจอทันที · Quick Live** และ **บันทึกภาพหน้าจอเข้าคลัง**

### 🎡 จับรางวัล (Lucky Draw)

วงล้อสุ่มจับรางวัลสำหรับงานเลี้ยงพนักงาน ใช้โน้ตบุ๊กเครื่องเดียวทั้งลงทะเบียนและกดหมุน หน้าควบคุมอยู่บนจอโน้ตบุ๊ก ส่วนวงล้อขึ้นบนจอเวที (จอที่เลือกไว้ที่ TARGET)

**เตรียมก่อนวันงาน**

1. ต่อจอเวที เปิดแอป เลือกจอที่ช่อง TARGET แล้วกด Switch Display
2. กดปุ่ม **🎡 จับรางวัล** ที่แถบด้านบน (สลับกลับไปหน้าเดิมด้วยปุ่ม **🎬 ควบคุมสื่อ**) แล้วกด **⚙ ตั้งค่า** → **นำเข้ารายชื่อหรือผลรางวัล (Excel / CSV)** ใช้ไฟล์ `.xlsx` หรือ `.csv` ที่มีหัวคอลัมน์ตามตารางนี้ (หัวตารางจะอยู่แถวที่ 1–10 ก็ได้ แอปอ่านรายชื่อจากแผ่นงานแรก)

   | คอลัมน์ | ต้องมีไหม | ชื่อหัวคอลัมน์ที่แอปรู้จัก |
   |---|---|---|
   | ชื่อ | ต้องมี | `ชื่อ-นามสกุล` หรือ `ชื่อ` กับ `นามสกุล` (มี `คำนำหน้า` ได้) |
   | รหัส | ไม่บังคับ | หัวคอลัมน์ที่มีคำว่า `รหัส` เช่น `รหัสพนักงาน` |
   | แผนก | ไม่บังคับ | `แผนก` `ฝ่าย` `หน่วยงาน` `สังกัด` |

   ตัวอย่างไฟล์อยู่ที่ `samples/lucky-draw-names-sample.csv` (ชื่อสมมติ) · ถ้ารหัสซ้ำ แอปจะนับเฉพาะแถวแรก
3. เสียง (อยู่ใน **⚙ ตั้งค่า**): ถ้าไม่เลือกไฟล์ แอปจะใช้เสียงที่สร้างเอง คือเสียงติ๊กตามช่องตอนหมุน และเสียงแตรตอนได้รางวัล ถ้าอยากใช้เสียงอื่นให้กด **เลือกไฟล์เสียง** (mp3, wav, ogg, m4a) กด **▶ ลองฟัง** เพื่อตรวจ และกด **ใช้เสียงโปรแกรม** เพื่อกลับไปใช้เสียงเดิม ไฟล์เสียงต้องอยู่ที่เดิม ห้ามย้ายหรือลบ
4. รางวัล (อยู่ใน **⚙ ตั้งค่า** หัวข้อ **รางวัล** · ไม่ตั้งก็จับได้ แต่จะไม่มีชื่อรางวัล): พิมพ์ชื่อรางวัลในช่อง "ชื่อรางวัล เช่น บัตรกำนัล 500 บาท" ใส่จำนวนหลังเครื่องหมาย × แล้วกด **+ เพิ่มรางวัล** (หรือ Enter) ทีละรายการ **เรียงตามลำดับที่จะจับ** เช่น รางวัลเล็กก่อน รางวัลใหญ่ท้ายสุด
   - แก้ชื่อหรือจำนวนในแถวได้เลย (บันทึกเมื่อกด Enter หรือออกจากช่อง) · ปุ่ม 🗑 ลบรางวัลที่ยังไม่มีใครได้
   - รางวัลที่มีคนได้ไปแล้วลบไม่ได้ และลดจำนวนให้น้อยกว่าที่แจกไปแล้วไม่ได้
5. ซ้อมลงทะเบียนและหมุนจริงสัก 2–3 รอบ เสร็จแล้วกด **⚙ ตั้งค่า** → **เริ่มใหม่** (รายชื่อที่นำเข้าและรายการรางวัลยังอยู่ จำนวนรางวัลกลับมาเต็ม ชื่อที่เพิ่มหน้างานตอนซ้อมจะถูกลบ)

**วันงาน: ลงทะเบียน**

- พิมพ์ชื่อหรือรหัสอย่างน้อย 2 ตัวอักษร แล้วคลิกชื่อ (หรือปุ่ม ลงทะเบียน) ถ้าเหลือคนเดียวกด Enter ได้เลย ช่องค้นหาจะว่างพร้อมรับคนต่อไป
- ไม่มีชื่อในรายชื่อ: กดแถว **+ เพิ่ม "…" เป็นชื่อใหม่และลงทะเบียน**
- ลงทะเบียนผิดคน: ค้นชื่อนั้นแล้วกด **ยกเลิก** (คนที่ได้รางวัลแล้วยกเลิกไม่ได้)

**วันงาน: จับรางวัล**

หน้าจับรางวัลแบ่งเป็น 3 ส่วน: ซ้ายลงทะเบียน · กลางเป็นภาพตัวอย่างวงล้อเหมือนบนจอเวที (หมุนพร้อมกันและหยุดที่คนเดียวกัน) · ขวาเป็นรายชื่อผู้ได้รางวัล ป้ายมุมขวาบนของส่วนกลางบอกว่าตอนนี้วงล้ออยู่บนจอเวทีหรือยัง ระหว่างอยู่หน้านี้ ปุ่มลัดของสื่อ (Enter, Space ฯลฯ) จะปิดไว้ ใช้ได้แค่ **B** (พักหน้าจอ)

1. ดูช่อง **🎁 รางวัลที่จับ** ใต้ภาพวงล้อ แอปเลือกรางวัลแรกที่ยังเหลือไว้ให้แล้ว และบอก "เหลือ … จาก …" ถ้าจะจับรางวัลอื่นก่อนให้เลือกจากช่องนี้ (รางวัลที่แจกครบแล้วจะเลือกไม่ได้ · เลือก "ไม่ระบุรางวัล" ได้ถ้าจะจับเพิ่มโดยไม่มีชื่อรางวัล)
2. กด **🎡 แสดงวงล้อบนจอ** วงล้อจะขึ้นแทนสิ่งที่อยู่บนจอเวที ป้ายใต้วงล้อแสดงชื่อรางวัลตัวใหญ่ และจำนวนผู้มีสิทธิ์ลุ้นใต้ชื่อ (ไม่ได้ตั้งรางวัล = แสดงจำนวนผู้มีสิทธิ์ลุ้นตัวใหญ่แบบเดิม)
3. พิธีกรประกาศรางวัลแล้วกด **▶ หมุนวงล้อ** วงล้อหมุนประมาณ 6 วินาที ชื่อใต้เข็มเปลี่ยนไปเรื่อย ๆ จนหยุดที่ผู้ได้รางวัล ป้ายขึ้น "🎉 ผู้ได้รับ (ชื่อรางวัล) 🎉"
4. ผู้ได้รางวัลจะถูกบันทึกพร้อมชื่อรางวัลและเวลา และตัดออกจากวงล้อทันที ดูรายชื่อได้ที่หัวข้อ **ผู้ได้รางวัล** (ล่าสุดอยู่บน ชื่อรางวัลสีทองอยู่ใต้ชื่อคน) หัวข้อนี้บอก "รางวัลเหลือ …" รวมทุกรางวัล และขึ้น "✓ แจกครบทุกรางวัล" เมื่อแจกหมด
5. รางวัลไหนแจกครบ ช่องรางวัลที่จับจะเลื่อนไปรางวัลถัดไปเอง แถบสถานะใต้ปุ่มบอกชื่อรางวัลต่อไป กด **🎡 แสดงวงล้อบนจอ** อีกครั้งเพื่อขึ้นชื่อรางวัลใหม่บนจอเวที (ถ้ากดหมุนเลย ชื่อรางวัลจะขึ้นที่ป้ายระหว่างหมุน)

สุ่มเฉพาะคนที่ลงทะเบียนแล้วและยังไม่ได้รางวัล โปรแกรมสุ่มด้วยตัวสุ่มของระบบ (`crypto`) ทุกคนมีโอกาสเท่ากัน ถ้ากด **พักหน้าจอ (B)** ส่งสื่ออื่นขึ้นจอ หรือกด Switch Display ระหว่างที่วงล้อหมุน รอบนั้นจะถูกยกเลิกและไม่บันทึกผล กดหมุนใหม่ได้

ข้อมูลทั้งหมดเก็บในเครื่องนี้ ปิดแล้วเปิดแอปใหม่ข้อมูลยังอยู่

**หลังงาน: Export ผู้เข้าร่วมและผลรางวัล และล้างรายชื่อ** (อยู่ใน **⚙ ตั้งค่า**)

- **📤 Export ผู้เข้าร่วมและผลรางวัล (.xlsx)** — เลือกที่เก็บไฟล์ (ชื่อตั้งต้น `ผู้เข้าร่วม-ปี-เดือน-วัน.xlsx`) ในไฟล์มี 3 แผ่นงาน
  - **ผู้เข้าร่วม** — สรุป รายชื่อทั้งหมด · มา · ไม่มา · วันเวลาที่ export และตารางทุกคนในรายชื่อ คอลัมน์ ลำดับ · รหัส · ชื่อ-นามสกุล · แผนก · สถานะ (มา / ไม่มา / มา (เพิ่มหน้างาน))
  - **ผู้ได้รางวัล** — จำนวนผู้ได้รางวัล และตารางเรียงตามลำดับที่จับ คอลัมน์ ลำดับ · รางวัล · รหัส · ชื่อ-นามสกุล · แผนก · เวลา (คนที่จับโดยไม่ระบุรางวัล ช่องรางวัลว่าง · ผู้ได้รางวัลที่บันทึกจากแอปรุ่นก่อน ช่องรางวัลและเวลาว่าง)
  - **รางวัล** — สรุป รางวัลทั้งหมด · แจกแล้ว · เหลือ และตารางรายการรางวัลตามลำดับที่ตั้งไว้ คอลัมน์ ลำดับ · รางวัล · จำนวน · แจกแล้ว · เหลือ
- **📥 นำเข้าผลรางวัล** — กด **นำเข้ารายชื่อหรือผลรางวัล** แล้วเลือกไฟล์ที่ Export จากหน้านี้ แอปจะคืนค่าให้ครบ: รายชื่อพร้อมสถานะ มา/ไม่มา · รายการรางวัล (แทนรายการเดิม) · ผู้ได้รางวัลพร้อมรางวัลและเวลา (ตัดออกจากวงล้อ) แล้วจับต่อจากรางวัลแรกที่ยังเหลือ ใช้เมื่อย้ายไปจับต่อที่เครื่องอื่น หรือข้อมูลในเครื่องหาย
  - ก่อนนำเข้า แอปจะถามยืนยันพร้อมบอกว่าไฟล์มีผู้ได้รางวัลกี่คน รางวัลกี่รายการ (ถ้าในแอปยังไม่มีข้อมูลเลย จะนำเข้าทันทีไม่ถาม)
  - ผู้ได้รางวัลจับคู่กับรายชื่อด้วยรหัส (คนที่เพิ่มหน้างานไม่มีรหัส ใช้ชื่อ) แถวที่หาคนไม่เจอจะถูกข้ามและบอกจำนวนในข้อความผล
  - เวลาที่ได้รางวัลกลับมาเป็นระดับนาที (ในไฟล์ไม่มีวินาที) · ไฟล์ที่ Export จากแอปรุ่นก่อน (มีแค่ 2 แผ่นงาน) ได้ผู้ได้รางวัลกลับมา แต่รายการรางวัลในแอปคงเดิม
  - ไฟล์รายชื่อทั่วไปหรือไฟล์จากโปรแกรมลงชื่อ (ไม่มีแผ่นงานผู้ได้รางวัล/รางวัล) นำเข้าเป็นรายชื่ออย่างเดียวเหมือนเดิม ผู้ได้รางวัลเดิมถูกล้าง รายการรางวัลคงเดิม
  - ถ้าแก้ไฟล์ใน Excel ก่อนนำเข้า อย่าเปลี่ยนชื่อแผ่นงาน **ผู้ได้รางวัล** และ **รางวัล** และหัวคอลัมน์ (แอปหาข้อมูลจากชื่อเหล่านี้)
- **ล้างรายชื่อทั้งหมด** — ลบทุกคนออกจากแอป พร้อมการลงทะเบียนและผู้ได้รางวัล กู้คืนไม่ได้ ควร Export เก็บไว้ก่อน แอปจะถามยืนยันพร้อมบอกจำนวนก่อนลบ เสียงและรายการรางวัลยังอยู่
- **เริ่มใหม่** — ต่างจากล้างรายชื่อทั้งหมด คือรายชื่อที่นำเข้ายังอยู่ ใช้ล้างผลหลังซ้อม (รายการรางวัลยังอยู่ และกลับไปเริ่มที่รางวัลแรก)

**ปัญหาที่พบบ่อย**

| อาการ | วิธีแก้ |
|---|---|
| นำเข้าไฟล์ .xls ไม่ได้ | เปิดไฟล์ใน Excel แล้วบันทึกเป็น `.xlsx` ก่อน |
| แจ้งว่าไม่พบรายชื่อในไฟล์ | ตรวจว่ามีหัวคอลัมน์ `ชื่อ-นามสกุล` หรือ `ชื่อ` กับ `นามสกุล` |
| ปุ่มหมุนวงล้อกดไม่ได้ | ยังไม่มีผู้มีสิทธิ์ลุ้น (ยังไม่มีใครลงทะเบียน หรือทุกคนได้รางวัลแล้ว) หรือวงล้อกำลังหมุนอยู่ |
| ช่องรางวัลที่จับเปลี่ยนไม่ได้ | วงล้อกำลังหมุนอยู่ รอให้หยุดก่อน |
| ช่องรางวัลที่จับขึ้น "ไม่ระบุรางวัล" เอง | แจกครบทุกรางวัลแล้ว (หัวข้อผู้ได้รางวัลขึ้น "✓ แจกครบทุกรางวัล") ถ้ามีรางวัลเพิ่ม ให้เพิ่มจำนวนหรือเพิ่มรางวัลใน **⚙ ตั้งค่า** |
| จอเวทียังแสดงผู้ได้รางวัลคนก่อน ไม่ขึ้นรางวัลถัดไป | กด **🎡 แสดงวงล้อบนจอ** อีกครั้ง |
| ลบรางวัลไม่ได้ (ปุ่ม 🗑 จาง) | มีคนได้รางวัลนั้นแล้ว ถ้าเป็นการซ้อม กด **เริ่มใหม่** ก่อน |
| ไม่มีเสียง | ตรวจว่าเสียงของเครื่องออกลำโพงตัวไหน ถ้าไฟล์เสียงที่เลือกเล่นไม่ได้ แอปจะใช้เสียงโปรแกรมแทน |
| Export แล้วขึ้นว่าไฟล์เปิดอยู่ใน Excel | ปิดไฟล์นั้นใน Excel ก่อน แล้วกด Export ใหม่ (หรือบันทึกเป็นชื่ออื่น) |
| นำเข้าไฟล์ Export แล้วผู้ได้รางวัลไม่กลับมา (ได้แค่รายชื่อ) | แผ่นงาน **ผู้ได้รางวัล** ถูกเปลี่ยนชื่อหรือหัวคอลัมน์ถูกแก้ ใช้ไฟล์ที่ Export ออกมาตรง ๆ |
| นำเข้าแล้วขึ้น "ข้ามผู้ได้รางวัลที่ไม่มีในรายชื่อ … คน" | รหัสหรือชื่อในแผ่นงานผู้ได้รางวัลไม่ตรงกับแผ่นงานผู้เข้าร่วม (ถูกแก้ในไฟล์) แก้ให้ตรงกันแล้วนำเข้าใหม่ |
| หน้าควบคุมไม่มีสี ปุ่มเรียงผิด | หน้าควบคุมโหลดสไตล์ Tailwind จากอินเทอร์เน็ต ต้องต่อเน็ต (ดูหมายเหตุบนสุดของ `src/control.html`) |

### 📝 โปรแกรมลงชื่อเข้างาน (แยกจากโปรแกรมจอเวที)

ใช้เมื่อโต๊ะลงทะเบียนกับจอเวทีเป็นคนละเครื่อง โปรแกรมลงชื่อเป็นไฟล์ `.exe` อีกตัว ทำได้แค่ นำเข้ารายชื่อ · ลงชื่อ · Export · ล้างข้อมูล ไม่ต้องใช้อินเทอร์เน็ต และเก็บข้อมูลแยกจากโปรแกรมจอเวที (เปิดบนเครื่องเดียวกันก็ไม่ปนกัน)

**ขั้นตอนวันงาน**

1. **เครื่องโต๊ะลงทะเบียน** — เปิดโปรแกรมลงชื่อ กด **📥 นำเข้ารายชื่อ** เลือกไฟล์รายชื่อจาก HR (Excel หรือ CSV รูปแบบเดียวกับหัวข้อจับรางวัล)
2. คนมาถึง: พิมพ์ชื่อหรือรหัสอย่างน้อย 2 ตัวอักษร แล้วกด **ลงชื่อ** (เหลือคนเดียวกด Enter ได้เลย) · ไม่มีในรายชื่อ กด **+ เพิ่ม … เป็นชื่อใหม่และลงชื่อ** · ลงผิดคน ค้นชื่อแล้วกด **ยกเลิก** · ตัวเลข **มาแล้ว / ยังไม่มา** ด้านบนนับให้ตลอด
   - **ดูว่าใครมาแล้ว / ใครยังไม่มา:** ตอนช่องค้นหาว่าง ใต้ช่องค้นหามีปุ่ม **ดูรายชื่อ: ทั้งหมด · มาแล้ว · ยังไม่มา** (มีจำนวนกำกับ) กดแล้วรายชื่อกลุ่มนั้นขึ้นด้านล่าง เรียงตามไฟล์ที่นำเข้า พร้อมฝ่าย ในรายการ **ยังไม่มา** กด **ลงชื่อ** ได้เลย ในรายการ **มาแล้ว** กด **ยกเลิก** ได้ ชื่อที่เพิ่มหน้างานอยู่ในรายการมาแล้ว
   - พอพิมพ์ในช่องค้นหา ปุ่มดูรายชื่อจะซ่อน และค้นจากทุกคนเสมอ (กันเพิ่มชื่อซ้ำ) ลบคำค้นหรือกด Esc ก็กลับมาที่รายการเดิม
3. ปิดรับลงชื่อ: กด **📤 Export ส่งเครื่องจอเวที** เลือกที่เก็บไฟล์ (ชื่อตั้งต้น `ผู้เข้าร่วม-ปี-เดือน-วัน.xlsx`) แล้วนำไฟล์ไปเครื่องจอเวทีด้วยแฟลชไดรฟ์ หรือส่งทาง Teams/อีเมล
4. **เครื่องจอเวที** — โปรแกรม Projector Control › **🎡 จับรางวัล** › **⚙ ตั้งค่า** › **นำเข้ารายชื่อหรือผลรางวัล** เลือกไฟล์นั้น แอปจะบอกว่า "ลงชื่อมาแล้ว … คน" และคนที่มาจะเป็นผู้มีสิทธิ์ลุ้นทันที
5. คนที่มาหลังนำเข้าไฟล์แล้ว ให้ลงทะเบียนเพิ่มที่หน้าจับรางวัลของเครื่องจอเวทีเอง (ส่วน "ลงทะเบียนหน้างาน")

การนำเข้าที่เครื่องจอเวทีจะแทนรายชื่อเดิมทั้งหมด จึงควรนำเข้าก่อนเริ่มจับรางวัล ถ้านำเข้าหลังจับไปแล้ว ผู้ได้รางวัลเดิมจะหาย

**ล้างข้อมูล** (ปุ่ม 🗑 ล้างข้อมูล): **ล้างการลงชื่อ** = ทุกคนกลับเป็นยังไม่มา รายชื่อยังอยู่ (ใช้หลังซ้อม) · **ล้างรายชื่อทั้งหมด** = ลบทุกคน กู้คืนไม่ได้ ควร Export ก่อน

### 🛠️ เทคโนโลยีที่ใช้ (Tech Stack)
- **Framework:** [Electron](https://www.electronjs.org/) (Version 29+)
- **Frontend Core:** HTML5, CSS3, Vanilla JavaScript
- **Build Tool:** [electron-builder](https://www.electron.build/)

### 💻 การติดตั้งและการพัฒนา

**สิ่งที่ต้องมีเบื้องต้น:**
- [Node.js](https://nodejs.org/) (แนะนำเวอร์ชัน LTS ล่าสุด)

**ขั้นตอนการทำงาน:**
1. โคลน (Clone) โปรเจกต์ หรือแตกไฟล์โปรเจกต์ไปยังโฟลเดอร์ปฏิบัติงาน
2. เปิด Terminal (หรือ Command Prompt) แล้วเข้าไปยังโฟลเดอร์ของโปรเจกต์
3. ติดตั้งไลบรารีที่จำเป็น (Dependencies):
   ```bash
   npm install
   ```
4. รันโปรเจกต์ในโหมดนักพัฒนา (Development Mode):
   ```bash
   npm start
   ```

### 📦 การสร้างไฟล์ติดตั้ง (Build .EXE)

**1. รูปแบบ Portable (ไม่ต้องติดตั้ง)**
แพ็คโปรเจกต์เป็นโฟลเดอร์ สามารถก๊อปปี้ไปเปิดใช้งานเครื่องอื่นได้ทันที
```bash
npx electron-packager . "Projector Control" --platform=win32 --arch=x64 --out=dist --overwrite
```

**2. รูปแบบ Setup Installer (ติดตั้งลงเครื่อง)**
แพ็คโปรเจกต์เป็นไฟล์ Setup เพื่อติดตั้งลง Windows ตามมาตรฐาน
```bash
npm run dist
```

> 📖 **ดูรายละเอียดการ Build เพิ่มเติมได้ที่ไฟล์:** [`HOW_BUILD_EXE.md`](HOW_BUILD_EXE.md)

---

<p align="center">
  <i>Developed by Mario</i>
</p>
