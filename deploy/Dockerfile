FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0
RUN pip install --no-cache-dir torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir "numpy>=2" "opencv-python-headless>=4.10,<5" "fastapi>=0.115" "uvicorn[standard]>=0.30"
COPY CNN/cnn.py CNN/emotionCNN.pth /app/CNN/
COPY web /app/web
WORKDIR /app/web
ENV OMP_NUM_THREADS=2
USER nobody
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--ws-max-size", "300000"]
