# tools/sound-pack — sinh gói âm thanh thông báo

Công cụ **build một lần**, KHÔNG chạy khi `npm run build`. Node thuần, không dependency. File đầu ra nằm ở `public/sounds/` và được commit.

```powershell
node tools/sound-pack/make-chime.mjs                 # -> public/sounds/chime/*.wav + manifest.json
node tools/sound-pack/make-mfc-classic.mjs           # -> public/sounds/mfc-classic/*.wav + manifest.json
node tools/sound-pack/make-mfc-classic.mjs --src <thu muc 3 wav> --ref <thu muc doi chieu hash>
```

- `wav.mjs`: đọc/ghi WAV PCM16, đổi tần số (windowed-sinc), đo RMS/đỉnh, chuẩn hoá. Định dạng khác PCM16 ⇒ ném `WavFormatError` (không đoán).
- Mức to chung: RMS đoạn có tiếng **−16 dBFS**, đỉnh ≤ **−1,5 dBFS** (hằng `TARGET_RMS_DB`/`PEAK_CEILING_DB`, đổi cả hai script nếu đổi).
- `make-mfc-classic.mjs` mặc định đọc `FUBillingD/sound` (chỉ đọc) và so hash với `ServerSide_ai/Debug/sound`.
- Ánh xạ cue → file ở hai script phải khớp `FALLBACK_MANIFESTS` trong `src/features/sound/soundPacks.ts`; `tests/sound-packs.test.ts` đối chiếu.
- `public/sounds/packs.json` là danh sách gói (sửa tay). Thêm gói giọng (S5) = thêm thư mục + manifest + một dòng ở `packs.json`.
