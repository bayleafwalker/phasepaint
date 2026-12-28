{ pkgs, player }:
let
  python = pkgs.python314.withPackages (ps: [ ps.pillow ]);
in pkgs.writeShellScriptBin "paint" ''
  export PATH=${pkgs.lib.makeBinPath [ player.compiler pkgs.clang ]}:$PATH
  export BLOOD_CC=${pkgs.clang}/bin/clang
  export PAINT_PLAYER=${pkgs.lib.getExe player}
  export PYTHONPATH=${../format}
  exec ${python}/bin/python3 ${./.}/paint.py "$@"
''
