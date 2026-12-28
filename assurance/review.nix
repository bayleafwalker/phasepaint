{ pkgs, blood, reference, scene }:
let
  scanner = pkgs.runCommandCC "motion-scanner" { buildInputs = [ pkgs.zlib ]; } ''
    $CC -DREVIEW -std=c17 -O3 -Wall -Wextra -Werror ${./motion.c} -lz -o $out
  '';
in pkgs.writeShellScriptBin "review" ''
  exec ${pkgs.python3}/bin/python3 ${./review.py} ${pkgs.lib.getExe blood} ${pkgs.lib.getExe reference} ${scanner} ${scene} "$@"
''
