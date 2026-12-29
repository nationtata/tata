"""Integration test: self-generated solid-color video, silence, and test captions."""
import json
import subprocess
import tempfile
from pathlib import Path

def run(*a):
    subprocess.run(a,check=True,stdin=subprocess.DEVNULL)
def main():
    script=Path(__file__).resolve().with_name("pack-local.py")
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp)
        (p/"tr1.srt").write_text("1\n00:00:00,100 --> 00:00:01,500\nDeneme bir\n")
        (p/"tr2.srt").write_text("1\n00:00:00,200 --> 00:00:01,600\nDeneme iki\n")
        run("ffmpeg","-nostdin","-v","error","-f","lavfi","-i","color=c=blue:s=1280x720:r=2:d=2","-f","lavfi","-i","anullsrc=r=48000:cl=stereo","-i",str(p/"tr1.srt"),"-map","0:v","-map","1:a","-map","2:s","-t","2","-c:v","libx264","-threads","2","-pix_fmt","yuv420p","-c:a","aac","-c:s","srt","-metadata:s:a:0","language=eng","-metadata:s:s:0","language=tur",str(p/"720.mkv"))
        run("ffmpeg","-nostdin","-v","error","-f","lavfi","-i","color=c=blue:s=1920x1080:r=2:d=2","-f","lavfi","-i","anullsrc=r=48000:cl=stereo","-i",str(p/"tr2.srt"),"-map","0:v","-map","1:a","-map","1:a","-map","2:s","-t","2","-c:v","libx264","-threads","2","-pix_fmt","yuv420p","-c:a","aac","-c:s","srt","-metadata:s:a:0","language=tur","-metadata:s:a:1","language=tur","-metadata:s:s:0","language=tur",str(p/"1080.mkv"))
        run("ffmpeg","-nostdin","-v","error","-f","lavfi","-i","color=c=blue:s=3840x2160:r=2:d=2","-c:v","libx264","-threads","2","-pix_fmt","yuv420p","-t","2",str(p/"2160.mkv"))
        run("ffmpeg","-nostdin","-v","error","-f","lavfi","-i","color=c=blue:s=854x480:r=2:d=2","-c:v","libx264","-threads","2","-pix_fmt","yuv420p","-t","2",str(p/"480.mkv"))
        (p/"config.json").write_text(json.dumps({"same_edit":True,"original_language":"en","inputs":[{"file":str(p/n)} for n in ["720.mkv","1080.mkv","2160.mkv","480.mkv"]]}))
        run("python3",str(script),str(p/"config.json"),str(p/"output"))
        out=p/"output"
        m=(out/"master.m3u8").read_text()
        for res in ["1280x720","1920x1080","3840x2160"]:assert res in m,res
        assert "854x480" not in m
        assert m.count("TYPE=AUDIO")==2
        assert 'NAME="Orijinal (İngilizce)"' in m and 'NAME="Türkçe Dublaj"' in m
        assert m.count("TYPE=SUBTITLES")==2
        for f in sorted(out.glob("v*.m3u8"))+sorted(out.glob("a*.m3u8")):
            run("ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe,crypto,data","-i",str(f),"-f","null","-")
        print("PASS: 3 video renditions, 2 selected audio tracks, 2 real WebVTT alternatives; all 5 media renditions decoded.")
if __name__=="__main__":main()
