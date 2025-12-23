# FILE: py_scripts/gen_srt.py
import sys
import os
import whisper
import math
import json

# 1. Lấy đường dẫn file từ tham số
if len(sys.argv) < 2:
    print("Vui lòng truyền đường dẫn file MP3!")
    sys.exit(1)

audio_path = sys.argv[1]

# Hàm chuyển đổi giây sang định dạng SRT (HH:MM:SS,mmm)
def format_timestamp(seconds):
    hours = math.floor(seconds / 3600)
    seconds %= 3600
    minutes = math.floor(seconds / 60)
    seconds %= 60
    milliseconds = round((seconds - math.floor(seconds)) * 1000)
    seconds = math.floor(seconds)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{milliseconds:03d}"

def generate_srt():
    try:
        # 2. Load Model Whisper (dùng 'base' cho cân bằng giữa tốc độ và chính xác)
        print(f"--- [SRT Generator] Loading Whisper Model...", flush=True)
        model = whisper.load_model("base")

        # 3. Transcribe file audio
        print(f"--- [SRT Generator] Transcribing: {os.path.basename(audio_path)}", flush=True)
        result = model.transcribe(audio_path, language="vi") # Hỗ trợ tiếng Việt
        
        # 4. Ghi ra file .srt
        srt_path = audio_path.rsplit('.', 1)[0] + ".srt"
        
        with open(srt_path, "w", encoding="utf-8") as f:
            for i, segment in enumerate(result['segments']):
                start = format_timestamp(segment['start'])
                end = format_timestamp(segment['end'])
                text = segment['text'].strip()
                
                # Cấu trúc SRT:
                # [Index]
                # [Start] --> [End]
                # [Text]
                f.write(f"{i + 1}\n")
                f.write(f"{start} --> {end}\n")
                f.write(f"{text}\n\n")
        
        print(f"SUCCESS: Đã tạo file srt tại {srt_path}")

    except Exception as e:
        print(f"ERROR: {str(e)}")

if __name__ == "__main__":
    # Fix lỗi hiển thị unicode trên console Windows
    sys.stdout.reconfigure(encoding='utf-8')
    generate_srt()