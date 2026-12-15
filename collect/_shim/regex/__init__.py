"""regex 대신 표준 re 를 쓰는 최소 대체 모듈.

이 PC 는 Windows 애플리케이션 제어 정책이 regex 패키지의 DLL(_regex)을 막아 transformers 를 불러오지 못한다.
transformers 가 import 할 때와 BERT·XLM-R 계열 토크나이저(fast, tokenizers 라이브러리)를 쓸 때는 \\p{..} 같은
regex 전용 문법이 필요 없어 표준 re 로 대신한다. 이 폴더는 collect/embed_guide.py, collect/train_gosi_cls.py 가
sys.path 앞에 넣을 때만 쓰인다.
"""
from re import *  # noqa: F401,F403
import re as _re

__version__ = "shim-re"
DEFAULT_VERSION = 0
V0 = V1 = VERSION0 = VERSION1 = 0
FULLCASE = F = 0
Regex = _re.Pattern
