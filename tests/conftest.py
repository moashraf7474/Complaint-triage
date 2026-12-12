import os
import tempfile

tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{tmp}/test.db"
os.environ["MODEL_PATH"] = f"{tmp}/model.joblib"
os.environ["MLFLOW_TRACKING_URI"] = ""
