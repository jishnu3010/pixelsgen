# PIXELSGEN — Model & Weight Licences

All checkpoints are pinned by exact revision/SHA-256 in `model_manifest.json` and
never committed to Git. Verify current terms at the source before commercial use.

| Model | Source | Pinned revision / SHA-256 | Licence | Commercial use |
| --- | --- | --- | --- | --- |
| SDXL Base 1.0 | `stabilityai/stable-diffusion-xl-base-1.0` | `462165984030d82259a11f4367a4eed129e94a7b` | CreativeML OpenRAIL++ | Permitted with use restrictions (no illegal/abusive content, no medical/legal advice, attribution of generated content). |
| Qwen Image Edit | `Qwen/Qwen-Image-Edit` | `ac7f9318f633fc4b5778c59367c8128225f1e3de` | Apache-2.0 | Permitted. |
| BiRefNet | `ZhengPeng7/BiRefNet` | `ee8863f3d5a45cee9a24359528309b5b8b8ced06` | MIT | Permitted. Uses `auto_map` custom Python (`birefnet.py`) — pin the revision and review the code before running. |
| Real-ESRGAN x4plus | `xinntao/Real-ESRGAN` release `v0.1.0` | `4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1` | BSD-3-Clause (source); weight terms not separately enumerated | Upstream code is BSD-3-Clause; verify weight redistribution rights with the rights holder before commercial redistribution. |

## Excluded models (and why)

- **TencentARC/GFPGAN v1.4** — Apache-2.0 *except* bundled DFDNet (CC BY-NC-SA 4.0) and
  StyleGAN2/NVIDIA non-commercial clauses. Excluded to keep permissions clean;
  the `face-enhance` operation therefore returns HTTP 503 with an explicit reason.
- **ai-forever/Real-ESRGAN** — model card does not declare a licence for the weights;
  official `xinntao/Real-ESRGAN` BSD-3-Clause release chosen instead.
- **black-forest-labs/FLUX.1-schnell** — Apache-2.0 but auto-gated (requires accepted
  terms and `HF_TOKEN`) and ~23.78 GB; deferred to avoid gating friction and 50 GB disk pressure.
- **SD 1.5 inpainting / ControlNet Canny / InstructPix2Pix** — SD 1.5 architecture would
  duplicate encoders/VAE alongside SDXL and Qwen-Image-Edit; Qwen-Image-Edit covers both
  instruction editing and masked inpainting.

## Runtime dependencies (Python worker)

PyTorch, TorchVision, Diffusers, Transformers, Accelerate, Pillow, NumPy, safetensors,
FastAPI, Uvicorn, Gradio + `spaces` (ZeroGPU only). Pin exact versions in the Space
`requirements.txt`; no model weights are bundled in the Git repository.
