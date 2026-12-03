FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 HF_HOME=/models CLIP_CACHE_DIR=/models
WORKDIR /srv
COPY requirements.txt .
# CPU-only torch keeps the image small
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch && pip install -r requirements.txt
COPY app app
# Pre-download weights into the image so cold starts do not hit the network
RUN python -c "import open_clip; open_clip.create_model_and_transforms('ViT-B-32', pretrained='laion2b_s34b_b79k', cache_dir='/models')"
RUN useradd -m app && chown -R app /models /srv
USER app
EXPOSE 8001
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]
