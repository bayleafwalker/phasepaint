"""Offline Marigold normal estimation. Accept only local safetensors weights."""
import argparse
from pathlib import Path
import numpy as np
from PIL import Image
import torch
from diffusers import MarigoldNormalsPipeline

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("model", type=Path)
parser.add_argument("plate", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
torch.set_num_threads(8)
model = MarigoldNormalsPipeline.from_pretrained(
    args.model, variant="fp16", torch_dtype=torch.float32, local_files_only=True,
    use_safetensors=True)
with Image.open(args.plate) as image, torch.inference_mode():
    result = model(image.convert("RGB"), num_inference_steps=4, processing_resolution=768,
                   generator=torch.Generator().manual_seed(7))
with args.output.open("xb") as f:
    np.save(f, result.prediction[0], allow_pickle=False)
