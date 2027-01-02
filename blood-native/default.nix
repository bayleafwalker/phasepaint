{ pkgs }:
let
  compiler = pkgs.stdenv.mkDerivation {
    pname = "blood";
    version = "0.0.25";
    src = pkgs.fetchurl {
      url = "https://github.com/anomalyco/blood/releases/download/v0.0.25/blood-0.0.25-linux-x86_64.tar.gz";
      sha256 = "0c5e90877eda2a174500dbe02f37b35b0c5e771a7e60919b3eb42cb517fd7e84";
    };
    sourceRoot = ".";
    dontBuild = true;
    dontStrip = true;
    nativeBuildInputs = [ pkgs.autoPatchelfHook ];
    installPhase = ''
      mkdir -p "$out/bin"
      cp -r blood std-store "$out/bin/"
      install -Dm644 LICENSE "$out/share/licenses/blood/LICENSE"
    '';
  };
  cc = pkgs.writeShellScript "blood-cc" ''
    exec ${pkgs.clang}/bin/clang \
      -isystem ${pkgs.sdl3.dev}/include -isystem ${pkgs.zlib.dev}/include -isystem ${pkgs.openssl.dev}/include \
      -L${pkgs.lib.getLib pkgs.sdl3}/lib -L${pkgs.lib.getLib pkgs.zlib}/lib -L${pkgs.lib.getLib pkgs.openssl}/lib \
      -Wno-unused-command-line-argument "$@"
  '';
in pkgs.stdenv.mkDerivation {
  pname = "phasepaint-blood";
  passthru.compiler = compiler;
  version = "0.1.0";
  src = pkgs.lib.fileset.toSource {
    root = ./.;
    fileset = pkgs.lib.fileset.unions [ ./src ./life ./package.blood ./platform.c ./packs ./desktop ];
  };
  nativeBuildInputs = [ compiler pkgs.clang ];
  buildInputs = [ pkgs.sdl3 pkgs.zlib pkgs.openssl ];
  BLOOD_CC = cc;
  buildPhase = ''
    export HOME="$TMPDIR"
    export XDG_CACHE_HOME="$TMPDIR/cache"
    cat life/*.blood >> src/phasepaint.blood
    mv life "$TMPDIR/life-parts"
    blood build --release -o phasepaint
  '';
  installPhase = ''
    install -Dm755 phasepaint -t "$out/bin"
    install -Dm644 packs/*.qfp.gz -t "$out/share/phasepaint"
    install -Dm644 desktop/phasepaint.desktop -t "$out/share/applications"
    install -Dm644 desktop/phasepaint.xml -t "$out/share/mime/packages"
    install -Dm644 desktop/phasepaint.svg -t "$out/share/icons/hicolor/scalable/apps"
  '';
  doInstallCheck = true;
  installCheckPhase = ''
    "$out/bin/phasepaint" --check
  '';
  meta.mainProgram = "phasepaint";
}
