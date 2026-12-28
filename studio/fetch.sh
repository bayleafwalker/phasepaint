#!/bin/sh
# Downloads public files only. The caller chooses a private cache directory.
set -eu
dest=${1:?Usage: sh fetch.sh CACHE_DIRECTORY}
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$dest/sam"
cd "$dest"
fetch(){
    curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 "$1" -o "$2"
}
for f in config.json preprocessor_config.json processor_config.json model.safetensors; do
    fetch "https://huggingface.co/facebook/sam2.1-hiera-tiny/resolve/main/$f" "sam/$f"
done
for f in raft_small_C_T_V2-01064c6d.pth squeezenet1_1-b8a52dc0.pth; do
    fetch "https://download.pytorch.org/models/$f" "$f"
done
fetch https://huggingface.co/facebook/cotracker3/resolve/main/scaled_offline.pth scaled_offline.pth
fetch https://codeload.github.com/facebookresearch/co-tracker/tar.gz/82e02e8029753ad4ef13cf06be7f4fc5facdda4d tracker.tar.gz
sha256sum -c "$here/SHA256SUMS"
