import boto3
from botocore.config import Config as BotoConfig

from .config import Config


def download(cfg: Config, key: str, dest: str) -> None:
    s3 = boto3.client(
        "s3",
        endpoint_url=cfg.s3_endpoint,
        region_name=cfg.s3_region,
        aws_access_key_id=cfg.s3_access_key,
        aws_secret_access_key=cfg.s3_secret_key,
        config=BotoConfig(s3={"addressing_style": "path"}, signature_version="s3v4"),
    )
    s3.download_file(cfg.s3_bucket, key, dest)
