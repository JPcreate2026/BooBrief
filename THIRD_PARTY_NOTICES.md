# Third-party notices

The portable build bundles the components below. Full license texts are in `licenses/`; Electron's and Chromium's own notices ship in the portable build as `LICENSE` and `LICENSES.chromium.html`.

| Component | Version | License | Where it appears | Notice file |
|-----------|---------|---------|------------------|-------------|
| Electron | 45.x (see `node_modules/electron/package.json`) | MIT | Runtime of the portable build | `LICENSE` (Electron) |
| Chromium and its third-party code (inside Electron) | as built into Electron | Mixed, listed in full | Runtime of the portable build | `LICENSES.chromium.html` |
| React, React DOM | 19.x | MIT | Bundled into the renderer | `licenses/react-MIT.txt` |
| whisper.cpp and ggml | v1.9.5 (build tag b5454) | MIT | `resources/vendor/whisper/` | `licenses/whisper.cpp-MIT.txt` |
| OpenAI Whisper `base.en` weights (ggml conversion) | pinned commit in `docs/whisper-provenance.md` | MIT | `resources/vendor/models/ggml-base.en.bin` | `licenses/openai-whisper-MIT.txt` |

Vite, TypeScript and the type packages are build tools. Their code is not shipped, apart from small helper snippets Vite adds to the renderer bundle (MIT).

## Source builds only: speaker separation (not in the portable ZIP)

Speaker separation needs the CAM++ model below, which is not redistributed. Without it the speaker-separation runtime can never run, so the portable ZIP leaves the whole runtime out. A local source build can still use it (`npm.cmd run fetch:models -- --include-unresolved`, then `npm.cmd run launch`).

| Component | Version | License | Notice file (in the source tree) |
|-----------|---------|---------|----------------------------------|
| sherpa-onnx speaker diarization | v2.0.3 | Apache-2.0 | `licenses/sherpa-onnx-Apache-2.0.txt` |
| ONNX Runtime (inside the sherpa-onnx v2.0.3 Windows archive) | 1.28.2 (DLL version resource, not Authenticode-signed) | MIT | `licenses/onnxruntime-MIT.txt` (text checked against Microsoft's NuGet license for 1.28.0 and 1.29.0; its ThirdPartyNotices.txt is not in the sherpa-onnx archive) |
| pyannote segmentation-3.0 (ONNX conversion) | pinned commit in `docs/diarization-provenance.md` | MIT | `licenses/pyannote-segmentation-3.0-MIT.txt` |

## Not redistributed: unresolved

| Component | Why it is excluded | Effect on the build |
|-----------|--------------------|---------------------|
| 3D-Speaker CAM++ `en_voxceleb_16k` speaker-embedding model | The publisher states Apache-2.0, but the model was trained on VoxCeleb2, which comes from public YouTube video. The owner has not cleared it for redistribution. | Speaker separation is not available in the portable ZIP. Transcription, minutes and Markdown copy work. Every line is shown as Unlabeled and no action owner is assigned. |

## Project license

BooBrief's own code is licensed under the MIT License: `LICENSE` in the source repository, shipped in the portable build as `LICENSE-BooBrief.txt` (the portable build's `LICENSE` file is Electron's). The third-party licenses above are separate and unchanged.
