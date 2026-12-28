{
  description = "Phasepaint — local Wayland player";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      player = pkgs.stdenv.mkDerivation {
        pname = "phasepaint";
        version = "0.1.0";
        src = pkgs.lib.fileset.toSource {
          root = ./.;
          fileset = pkgs.lib.fileset.unions [
            ./native/main.c ./native/host.js ./engine/grain.rs ./wasm.js ./palette.js ./scene.js ./scenes.js
            ./demo.png
          ];
        };
        nativeBuildInputs = [ pkgs.pkg-config pkgs.rustc ];
        buildInputs = [ pkgs.sdl3 pkgs.libpng pkgs.quickjs ];
        buildPhase = ''
          runHook preBuild
          rustc --edition 2021 --crate-type staticlib -C opt-level=3 -C panic=abort engine/grain.rs -o grain.a
          $CC -std=c17 -O3 -Wall -Wextra -Werror -Wno-unused-parameter \
            -DART_DIR=\"$out/share/phasepaint/\" native/main.c \
            grain.a ${pkgs.quickjs}/lib/quickjs/libquickjs.a \
            $(pkg-config --cflags --libs sdl3 libpng) -ldl -lm -pthread -o phasepaint
          runHook postBuild
        '';
        installPhase = ''
          runHook preInstall
          install -Dm755 phasepaint -t "$out/bin"
          install -Dm644 *.png palette.js scene.js scenes.js wasm.js native/host.js -t "$out/share/phasepaint"
          runHook postInstall
        '';
        doInstallCheck = true;
        installCheckPhase = ''
          "$out/bin/phasepaint" --check
        '';
        meta.mainProgram = "phasepaint";
      };
    in {
      packages.${system} = {
        paint = import ./author { inherit pkgs; player = self.packages.${system}.blood; };
        review = import ./assurance/review.nix {
          inherit pkgs; blood = self.packages.${system}.blood; reference = player; scene = "demo";
        };
        default = self.packages.${system}.blood; reference = player; blood = import ./blood-native { inherit pkgs; }; };
      checks.${system} = { inherit player; inherit (self.packages.${system}) blood; };
    };
}
