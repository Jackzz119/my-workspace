"""给素材做预览：从标准输入读 [{id, src, dst}]，长边缩到 900（写了 long 的按它），存成 webp；动图取正中一帧，另记下帧数。
打印 {id: {w, h, frames}}。一个进程做完全部，不同时开几个。"""
import json, os, sys
from PIL import Image
out = {}
for job in json.load(sys.stdin):
    try:
        with Image.open(job['src']) as im:
            n = getattr(im, 'n_frames', 1)
            size = im.size
            if n > 1: im.seek(n // 2)
            a = im.convert('RGBA' if 'A' in im.getbands() or 'transparency' in im.info else 'RGB')
            a.thumbnail((job.get('long', 900),) * 2, Image.LANCZOS)
            os.makedirs(os.path.dirname(job['dst']), exist_ok=True)
            a.save(job['dst'], 'WEBP', quality=82, method=4)
            out[job['id']] = dict(w=size[0], h=size[1], **({'frames': n} if n > 1 else {}))
    except Exception as e:
        out[job['id']] = dict(error=str(e))
print(json.dumps(out))
