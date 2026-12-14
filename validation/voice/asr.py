from pywhispercpp.model import Model
import numpy as np,sys
model=Model('./whisper.bin',n_threads=2,language="en",no_context=True,context_params={"use_gpu":False},print_progress=False,print_realtime=False,print_timestamps=False,redirect_whispercpp_logs_to=None)
data=np.frombuffer(sys.stdin.buffer.read(),dtype=np.int16).astype(np.float32) / 32768
print(" ".join(segment.text.strip() for segment in model.transcribe(data)))
