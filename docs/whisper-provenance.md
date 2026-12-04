# whisper.cpp provenance (Phase 3)

Approved by the owner: whisper.cpp Windows x64 CPU build and the `base.en` model only. Both were downloaded once from official upstream sources and verified against upstream SHA-256 values before use. They live in `vendor/` (git-ignored) and are never fetched by the app at runtime.

## Engine
| Item | Value |
|------|-------|
| Project | https://github.com/ggml-org/whisper.cpp (MIT license) |
| Release | v1.9.5. Its Windows binaries are published on the matching build tag `b5454` (2026-10-06). v1.9.6 (2026-11-23) ships source only, no Windows binaries |
| Artifact | `https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip` |
| Size | 8,928,640 bytes |
| Upstream SHA-256 (GitHub asset digest) | `6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb` |
| Downloaded SHA-256 | identical |
| Build | CPU only (SSE4.2 to AVX-512 runtime dispatch). No CUDA or Vulkan |

## Model
| Item | Value |
|------|-------|
| Repository | https://huggingface.co/ggerganov/whisper.cpp (MIT, OpenAI Whisper weights converted to ggml) |
| File | `ggml-base.en.bin`, pinned to commit `80da2d8bfee42b0e836fc3a9890373e5defc00a6` |
| Size | 147,964,211 bytes |
| Upstream SHA-256 (Hugging Face LFS) | `a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002` |
| Downloaded SHA-256 | identical |

## Installed files used by BooBrief
BooBrief verifies these hashes (pinned in `electron/whisperRunner.ts`) once per run before transcribing. A missing or changed file disables Local Whisper with a visible reason.

| File | SHA-256 |
|------|---------|
| whisper/whisper-cli.exe | 331dba46d6427105d2b802cdbc7eae916ea1c5abf9b0d3b5cfe460d8db8e4366 |
| whisper/whisper.dll | 034396d75bb5720c1851674ff64a96192b58f6927b68d334ebd254ce6cad9674 |
| whisper/ggml.dll | 31fe18616d872af9b6134b47a6dff8072ae4ecbe5df0273f4f8dc36766c9db8e |
| whisper/ggml-base.dll | bede0d6b2d387236ecd2b5dd676d51c8984b5b6e0ae461a12174e9c01345c5f0 |
| whisper/ggml-cpu-*.dll (9 CPU variants) | see `PINNED` in `electron/whisperRunner.ts` |
| models/ggml-base.en.bin | a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002 |

The zip also contains other upstream tools (server, stream, parakeet, tests). BooBrief never runs them. They can be dropped when packaging.

## Reinstall (owner action)
```powershell
cd <project folder>
Invoke-WebRequest https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip -OutFile vendor\whisper-bin-x64.zip
Invoke-WebRequest https://huggingface.co/ggerganov/whisper.cpp/resolve/80da2d8bfee42b0e836fc3a9890373e5defc00a6/ggml-base.en.bin -OutFile vendor\models\ggml-base.en.bin
Get-FileHash vendor\whisper-bin-x64.zip, vendor\models\ggml-base.en.bin -Algorithm SHA256
Expand-Archive vendor\whisper-bin-x64.zip vendor\x; Copy-Item vendor\x\Release\* vendor\whisper -Recurse; Remove-Item vendor\x -Recurse
```

## Licensing notes for commercial distribution
- whisper.cpp and ggml: MIT. Include the copyright notice and license text in the installer.
- Whisper model weights: MIT (OpenAI). Same notice requirement.
- The bundled `SDL2.dll` (zlib license) is not used by `whisper-cli.exe` and can be excluded.
