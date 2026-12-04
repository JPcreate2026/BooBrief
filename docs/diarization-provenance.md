# Speaker diarization provenance (Phase 4)

Approved by the owner: the sherpa-onnx Windows CPU program, the pyannote segmentation model and one speaker-embedding model. Each was downloaded once from its official upstream source and checked against an upstream SHA-256 before use. The files live in `vendor/` (git-ignored). The app never downloads anything at runtime.

## Engine
| Item | Value |
|------|-------|
| Project | https://github.com/k2-fsa/sherpa-onnx (Apache-2.0) |
| Release | v2.0.3 |
| Artifact | `https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.3/sherpa-onnx-v2.0.3-win-x64-shared-MT-Release.tar.bz2` (MT = static C runtime, no VC++ redistributable needed) |
| Size | 32,180,449 bytes |
| Upstream SHA-256 (GitHub asset digest) | `1d2414ac8921f718ba3188782f80475f525a3d82eeb59cef75ceb9360fbf8182` |
| Downloaded SHA-256 | identical |
| Files used | `bin/sherpa-onnx-offline-speaker-diarization.exe`, `bin/onnxruntime.dll`, `bin/onnxruntime_providers_shared.dll`, copied to `vendor/diarize/` |
| Bundled runtime | ONNX Runtime (MIT) |

## Segmentation model
| Item | Value |
|------|-------|
| Original | https://huggingface.co/pyannote/segmentation-3.0 (MIT license on the model card; the gate only asks for contact details) |
| ONNX conversion used | https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0, file `model.onnx` at commit `9403a6902bb58e3d5ae8c7e77c3422de279db2e0` (by the sherpa-onnx maintainer; includes the MIT LICENSE) |
| Size | 5,992,913 bytes |
| Upstream SHA-256 (Hugging Face LFS) | `220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079` |
| Downloaded SHA-256 | identical. Stored as `vendor/models/diarization/pyannote-segmentation-3.0.onnx` with its LICENSE |
| Note | The GitHub release `.tar.bz2` of the same model has no GitHub digest (uploaded 2024), so the hash-verifiable Hugging Face file was used instead |

## Speaker-embedding model
| Item | Value |
|------|-------|
| Original | 3D-Speaker CAM++ English, ModelScope `iic/speech_campplus_sv_en_voxceleb_16k`, license "Apache License 2.0" (publisher: Alibaba Tongyi Lab). Trained on VoxCeleb2 |
| ONNX file used | `https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx` |
| Size | 29,596,979 bytes |
| Upstream SHA-256 (GitHub asset digest) | `98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5` |
| Downloaded SHA-256 | identical |

## Installed files verified by BooBrief (pinned in `electron/whisperRunner.ts`)
| File | SHA-256 |
|------|---------|
| diarize/sherpa-onnx-offline-speaker-diarization.exe | 7546a220118bc801dae9ade3c105919dc790e247725c3e02baf882a05b7cca4e |
| diarize/onnxruntime.dll | 7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25 |
| diarize/onnxruntime_providers_shared.dll | 551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d |
| models/diarization/pyannote-segmentation-3.0.onnx | 220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079 |
| models/diarization/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx | 98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5 |

If a file is missing or changed, speaker separation is disabled and the reason is shown. Transcription keeps working, with all lines Unlabeled.

## Licensing notes for commercial distribution (owner review before shipping)
- sherpa-onnx: Apache-2.0. ONNX Runtime: MIT. The release archive has no license file, so add the upstream LICENSE texts to the installer.
- pyannote segmentation-3.0: MIT. Keep the copyright notice (stored next to the model).
- 3D-Speaker CAM++ en VoxCeleb: the publisher states Apache-2.0. The training data, VoxCeleb2, is built from public YouTube videos whose copyright stays with their owners. The model license itself is clear, but the training-data background is worth a legal check before commercial release.
