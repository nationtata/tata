"""Package authorized local copies of one edit into a single HLS VOD.

Usage: python3 pack-local.py config.json output-directory
Config: {"same_edit":true,"original_language":"en","inputs":[{"file":"movie.mkv"},{"file":"dub.mkv","offset":0.0}]}
Language overrides for untagged tracks: {"file":"dub.mkv","languages":{"1":"tr"}}
No remote URLs, automatic edit matching, DRM removal or generated tracks.
"""
import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path

def run(*args):
    subprocess.run(args, check=True, stdin=subprocess.DEVNULL)

def inspect(path):
    p=Path(path).resolve(strict=True)
    if not p.is_file():
        raise ValueError("Local file expected")
    raw=subprocess.check_output(["ffprobe","-v","error","-protocol_whitelist","file,pipe",
        "-show_streams","-show_format","-of","json",str(p)], text=True)
    obj=json.loads(raw)
    return str(p),obj["streams"],float(obj["format"]["duration"])

def language(value):
    s=str(value or "").lower().strip().split("-")[0]
    aliases={"tur":"tr","turkish":"tr","türkçe":"tr","eng":"en","english":"en","kor":"ko",
             "korean":"ko","jpn":"ja","japanese":"ja","zho":"zh","chi":"zh","fra":"fr",
             "fre":"fr","deu":"de","ger":"de","spa":"es","ita":"it","rus":"ru","por":"pt",
             "ara":"ar","hin":"hi","tha":"th"}
    s=aliases.get(s,s)
    return s if re.fullmatch(r"[a-z]{2}",s) else ""

TURKISH_NAMES={"en":"İngilizce","ko":"Korece","ja":"Japonca","zh":"Çince","fr":"Fransızca",
               "de":"Almanca","es":"İspanyolca","it":"İtalyanca","ru":"Rusça","pt":"Portekizce",
               "ar":"Arapça","hi":"Hintçe","th":"Tayca","tr":"Türkçe"}
def audio_name(lang,original):
    return ("Türkçe (Orijinal)" if original=="tr" else "Türkçe Dublaj") if lang=="tr" else "Orijinal ("+TURKISH_NAMES.get(lang,lang)+")"
def tier(w,h):
    nominal={3840:2160,1920:1080,1280:720,854:480,640:360}.get(w)
    return nominal if h not in (720,1080,2160,480,360) and nominal and 1.9<=w/h<=2.8 and h<nominal else h

def segments(path):
    return sum(float(x) for x in re.findall(r"#EXTINF:([0-9.]+)",path.read_text()))

def make(config, destination):
    if config.get("same_edit") is not True:
        raise ValueError("Confirm all files contain the same edit (same_edit=true)")
    original=language(config.get("original_language"))
    if not original:
        raise ValueError("Provide the verified original_language")
    entries=[]
    for item in config["inputs"]:
        path,streams,duration=inspect(item["file"])
        offset=float(item.get("offset",0))
        if not math.isfinite(offset) or not math.isfinite(duration) or duration<=0:
            raise ValueError("Invalid duration/offset")
        for s in streams:
            s["_language"]=language(item.get("languages",{}).get(str(s["index"]),s.get("tags",{}).get("language")))
        entries.append((path,streams,duration,offset))
    total=next(duration for _,streams,duration,offset in entries if abs(offset)<=0.001 and any(s["codec_type"]=="video" and not s.get("disposition",{}).get("attached_pic") for s in streams))
    video_candidates=[];audio_candidates={};subtitle_candidates=[]
    for path,streams,duration,offset in entries:
        if abs(offset)>120 or abs(duration+offset-total)>1.0:
            raise ValueError("Duration mismatch: confirm matching edits and offsets")
        for s in streams:
            st=s["codec_type"]; lang=s["_language"]
            if st=="video" and not s.get("disposition",{}).get("attached_pic") and abs(duration-total)<=0.25 and abs(offset)<=0.001:
                video_candidates.append((path,s,offset))
            elif st=="audio" and lang in {original,"tr"}:
                score=(int(s.get("disposition",{}).get("default",0)),int(s.get("channels",0)),int(s.get("bit_rate",0) or 0))
                if lang not in audio_candidates or score>audio_candidates[lang][0]:
                    audio_candidates[lang]=(score,path,s,offset)
            elif st=="subtitle" and lang=="tr" and s.get("codec_name") in {"subrip","ass","ssa","webvtt","mov_text","text"}:
                subtitle_candidates.append((path,s,offset))
    wanted=[v for v in video_candidates if tier(int(v[1]["width"]),int(v[1]["height"])) in (720,1080,2160)]
    if not wanted:
        wanted=[v for v in video_candidates if tier(int(v[1]["width"]),int(v[1]["height"])) in (360,480)] or video_candidates
    if not wanted or original not in audio_candidates:
        raise ValueError("No video or verified original-language audio; tag the supplied tracks before packaging")
    # Never leave a half-written package at its final destination.
    destination=Path(destination).resolve()
    if destination.exists():
        raise ValueError("Destination already exists")
    destination.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".tek-yayin-",dir=destination.parent) as work:
        out=Path(work)/"package";out.mkdir()
        videos=[];audio=[];subtitles=[];seen=set();subtitle_texts=set()
        base=["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe"]
        common=["-t",str(total),"-f","hls","-hls_time","4","-hls_playlist_type","vod","-hls_segment_type","fmp4"]
        for path,s,offset in sorted(wanted,key=lambda x:tier(int(x[1]["width"]),int(x[1]["height"]))):
            idx=s["index"];w,h=int(s["width"]),int(s["height"]);level=tier(w,h)
            if level in seen:continue
            seen.add(level);pref=f"v{len(videos)}";bw=max(400000,min(24000000,round(w*h*3.5)))
            # Re-encode only the provided video; uniform keyframe timing.
            run(*base,"-i",path,"-map",f"0:{idx}","-an","-sn","-dn","-c:v","libx264","-threads","2",
                "-preset","veryfast","-pix_fmt","yuv420p","-b:v",str(bw),"-sc_threshold","0",
                "-force_key_frames","expr:gte(t,n_forced*4)",*common,"-hls_flags","independent_segments",
                "-hls_fmp4_init_filename",pref+"-init.mp4","-hls_segment_filename",str(out/(pref+"-%04d.m4s")),str(out/(pref+".m3u8")))
            videos.append((pref,w,h,bw))
        for lang in dict.fromkeys((original,"tr")):
            if lang not in audio_candidates:continue
            _,path,s,offset=audio_candidates[lang];pref=f"a{len(audio)}";idx=s["index"]
            delay=(f"adelay={round(offset*1000)}:all=1," if offset>0 else f"atrim=start={-offset},asetpts=PTS-STARTPTS," if offset<0 else "")
            run(*base,"-i",path,"-map",f"0:{idx}","-vn","-sn","-dn","-af",delay+"apad","-c:a","aac",
                "-ar","48000","-b:a","160k",*common,"-hls_fmp4_init_filename",pref+"-init.mp4",
                "-hls_segment_filename",str(out/(pref+"-%04d.m4s")),str(out/(pref+".m3u8")))
            audio.append((pref,lang,audio_name(lang,original)))
        for path,s,offset in subtitle_candidates:
            pref=f"s{len(subtitles)}";idx=s["index"];vtt=out/(pref+".vtt")
            run(*base,"-itsoffset",str(offset),"-i",path,"-map",f"0:{idx}","-c:s","webvtt","-t",str(total),str(vtt))
            content=vtt.read_bytes()
            if content in subtitle_texts or b"-->" not in content:
                vtt.unlink();continue
            subtitle_texts.add(content)
            (out/(pref+".m3u8")).write_text(f"#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:{math.ceil(total)}\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:{total:.3f},\n{pref}.vtt\n#EXT-X-ENDLIST\n")
            subtitles.append((pref,"tr",f"Türkçe {len(subtitles)+1}"))
        for pref,*_ in videos+audio:
            if abs(segments(out/(pref+".m3u8"))-total)>0.25:
                raise ValueError("Packaged rendition duration mismatch")
        master=["#EXTM3U","#EXT-X-VERSION:7","#EXT-X-INDEPENDENT-SEGMENTS"]
        for tracks,typ,group in [(audio,"AUDIO","a"),(subtitles,"SUBTITLES","s")]:
            for i,(pref,lang,name) in enumerate(tracks):
                master.append(f'#EXT-X-MEDIA:TYPE={typ},GROUP-ID="{group}",NAME="{name}",LANGUAGE="{lang}",DEFAULT={"YES" if i==0 and typ=="AUDIO" else "NO"},AUTOSELECT={"YES" if typ=="AUDIO" or i==0 else "NO"},URI="{pref}.m3u8"')
        for pref,w,h,bw in videos:
            master.append(f'#EXT-X-STREAM-INF:BANDWIDTH={bw+180000},RESOLUTION={w}x{h}'+(',AUDIO="a"' if audio else '')+(',SUBTITLES="s"' if subtitles else ''))
            master.append(pref+".m3u8")
        (out/"master.m3u8").write_text("\n".join(master)+"\n")
        out.rename(destination)
    print(json.dumps({"videos":len(videos),"audio":len(audio),"subtitles":len(subtitles),"output":str(destination/"master.m3u8")},ensure_ascii=False))

if __name__=="__main__":
    if len(sys.argv)!=3:
        sys.exit(__doc__)
    make(json.loads(Path(sys.argv[1]).read_text()),sys.argv[2])
