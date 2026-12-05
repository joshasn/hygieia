FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 HF_HOME=/models CLIP_CACHE_DIR=/models
WORKDIR /srv
COPY requirements.txt .
# open_clip imports torchvision. Install torch AND torchvision together from the CPU index so their versions match and
# pip does not pull the huge CUDA build of torchvision from PyPI (a mismatched pair fails with "operator torchvision::nms does not exist").
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision \
 && pip install -r requirements.txt
COPY app app
# Pre-download weights into the image so cold starts do not hit the network
RUN python -c "import open_clip; open_clip.create_model_and_transforms('ViT-B-32', pretrained='laion2b_s34b_b79k', cache_dir='/models')"
RUN useradd -m app && chown -R app /models /srv
USER app
EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=4).status == 200 else 1)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]
