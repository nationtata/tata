"""Create a single HLS VOD from authorized, local copies of the same edit.

Usage: python3 pack-local.py config.json output-directory
Config: {"same_edit":true,"inputs":[{"file":"video.mp4"},{"file":"dub.mkv","offset":0.0}]}
All audio tracks and text subtitles are taken from the supplied files. Positive
offset delays audio/subtitles. Video variants must already have matching edits.
No remote URL, DRM removal, or automatic edit matching is performed.
"""
import json
import re
import subprocess
import sys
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

def label(s):
    return re.sub(r'[^a-zA-Z0-9 ._()-]', '', str(s))[:64] or "und"

def segments(path):
    return sum(float(x) for x in re.findall(r"#EXTINF:([0-9.]+)",path.read_text()))

def make(config, destination):
    if config.get("same_edit") is not True:
        raise ValueError("Confirm the files all contain the same edit (same_edit=true)")
    entries=[]
    for item in config["inputs"]:
        path,streams,duration=inspect(item["file"])
        entries.append((path,streams,duration,float(item.get("offset",0))))
    total=next(duration for _,streams,duration,_ in entries if any(s["codec_type"]=="video" and not s.get("disposition",{}).get("attached_pic") for s in streams))
    out=Path(destination)
    out.mkdir(parents=True,exist_ok=False)
    out=out.resolve()
    videos=[]; audio=[]; subtitles=[]; seen_res=set()
    base=["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file,pipe"]
    common=["-t",str(total),"-f","hls","-hls_time","4","-hls_playlist_type","vod","-hls_segment_type","fmp4"]
    for path,streams,duration,offset in entries:
        if abs(offset)>120 or abs(duration+offset-total)>1.0:
            raise ValueError("Duration mismatch: use matching versions and verify offsets")
        for s in streams:
            st=s["codec_type"]; idx=s["index"]; tags=s.get("tags",{})
            lang=label(tags.get("language","und")); name=label(tags.get("title",lang))
            if st=="video" and not s.get("disposition",{}).get("attached_pic"):
                if abs(duration-total)>0.25 or abs(offset)>0.001:
                    continue
                w,h=int(s["width"]),int(s["height"])
                if (w,h) in seen_res:
                    continue
                seen_res.add((w,h)); pref=f"v{len(videos)}"
                bw=max(400000,min(24000000,round(w*h*3.5)))
                run(*base,"-i",path,"-map",f"0:{idx}","-an","-sn","-dn","-c:v","libx264",
                    "-preset","veryfast","-pix_fmt","yuv420p","-b:v",str(bw),"-sc_threshold","0",
                    "-force_key_frames","expr:gte(t,n_forced*4)",*common,"-hls_flags","independent_segments",
                    "-hls_fmp4_init_filename",pref+"-init.mp4","-hls_segment_filename",str(out/(pref+"-%04d.m4s")),str(out/(pref+".m3u8")))
                videos.append((pref,w,h,bw))
            elif st=="audio":
                pref=f"a{len(audio)}"
                # Correct an operator-supplied offset, then pad/truncate to the reference duration.
                delay=(f"adelay={round(offset*1000)}:all=1," if offset>0 else f"atrim=start={-offset},asetpts=PTS-STARTPTS," if offset<0 else "")
                run(*base,"-i",path,"-map",f"0:{idx}","-vn","-sn","-dn","-af",delay+"apad","-c:a","aac",
                    "-ar","48000","-b:a","160k",*common,"-hls_fmp4_init_filename",pref+"-init.mp4",
                    "-hls_segment_filename",str(out/(pref+"-%04d.m4s")),str(out/(pref+".m3u8")))
                audio.append((pref,lang,name))
            elif st=="subtitle" and s.get("codec_name") in {"subrip","ass","ssa","webvtt","mov_text","text"}:
                pref=f"s{len(subtitles)}"
                run(*base,"-itsoffset",str(offset),"-i",path,"-map",f"0:{idx}","-c:s","webvtt","-t",str(total),str(out/(pref+".vtt")))
                (out/(pref+".m3u8")).write_text(f"#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:{int(total)+1}\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:{total:.3f},\n{pref}.vtt\n#EXT-X-ENDLIST\n")
                subtitles.append((pref,lang,name))
    if not videos:
        raise ValueError("No verified video variant")
    for pref,*_ in videos+audio:
        if abs(segments(out/(pref+".m3u8"))-total)>0.25:
            raise ValueError("Packaged rendition duration mismatch")
    master=["#EXTM3U","#EXT-X-VERSION:7"]
    for tracks,typ,group in [(audio,"AUDIO","a"),(subtitles,"SUBTITLES","s")]:
        seen=set()
        for i,(pref,lang,name) in enumerate(tracks):
            master.append(f'#EXT-X-MEDIA:TYPE={typ},GROUP-ID="{group}",NAME="{name} {i+1}",LANGUAGE="{lang}",DEFAULT={"YES" if i==0 and typ=="AUDIO" else "NO"},AUTOSELECT={"YES" if lang not in seen else "NO"},URI="{pref}.m3u8"')
            seen.add(lang)
    for pref,w,h,bw in videos:
        master.append(f'#EXT-X-STREAM-INF:BANDWIDTH={bw+180000},RESOLUTION={w}x{h}'+(',AUDIO="a"' if audio else '')+(',SUBTITLES="s"' if subtitles else ''))
        master.append(pref+".m3u8")
    (out/"master.m3u8").write_text("\n".join(master)+"\n")
    print(json.dumps({"videos":len(videos),"audio":len(audio),"subtitles":len(subtitles),"output":str(out/"master.m3u8")}))
if __name__=="__main__":
    if len(sys.argv)!=3:
        sys.exit(__doc__)
    make(json.loads(Path(sys.argv[1]).read_text()),sys.argv[2])
