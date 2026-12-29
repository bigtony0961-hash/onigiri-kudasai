# 오니기리 구다사이

카메라로 찍은 사진을 기기 안에서 애니메이션 느낌의 그림으로 바꾸는 웹앱(PWA)입니다. 처음 한 번 열어 두면 인터넷 없이도 작동하고, 사진은 전송하지 않습니다.

## 폴더 구조

```
index.html             화면
style.css
manifest.webmanifest   홈 화면 추가 정보
sw.js                  오프라인 저장
js/app.js              촬영, 갤러리, 비교, 변환 강도, 저장
js/worker.js           변환 순서: 전처리 → 모델 → (실패하면) 필터
js/face.js             얼굴 찾기, 기울기 맞춤, 역광 보정, 눈·턱 비율
js/model.js            1순위: ONNX Runtime + AnimeGANv3
js/fallback.js         2순위: 양방향 필터 + 색 단계 축소 + 윤곽선
js/image.js            자르기, 흐림, 색 맞춤 같은 공통 함수
js/post.js             후처리: 따뜻한 색, 빛 번짐, 종이 질감
js/ort.wasm.min.js     onnxruntime-web 1.20.1
models/anime.part0.bin, anime.part1.bin   AnimeGANv3 (ONNX를 둘로 나눈 것)
models/face.bin        YuNet 얼굴 찾기 (ONNX)
assets/                아이콘, 하늘과 풀밭 그림, 예시 사진
```

## 실행

설치할 패키지는 없습니다. 이 폴더에서 아래를 실행하고 http://localhost:8000 을 엽니다.

    python -m http.server 8000

`index.html`을 더블클릭하면 작동하지 않습니다. 폰에서 카메라와 오프라인 기능을 쓰려면 https 주소가 필요합니다.
코드를 고친 뒤에는 `sw.js`의 `CACHE` 이름을 바꾸면 폰에 저장된 이전 파일이 새로 바뀝니다.

## 모델 바꾸기

ONNX 파일을 `models/`에 넣고 `js/model.js`의 파일 이름을 고칩니다. 입력이 `[1, 세로, 가로, RGB]`, 값이 -1~1인 모델이면 그대로 쓸 수 있습니다. AnimeGANv2의 PyTorch 변환판은 `[1, RGB, 세로, 가로]`라 `drawWithModel`에서 순서를 바꿔야 합니다.

## 조절하는 곳

| 바꾸고 싶은 것 | 위치 |
|---|---|
| 역광 보정 세기 | `js/face.js`의 `goal`, `gamma` |
| 필터의 윤곽선, 색 단계 | `js/fallback.js`의 `line`, `steps` |
| 화질과 속도 | `js/app.js`의 `quality` |
| 하늘, 풀, 그늘 색 | `js/post.js`의 `fresh` |
| 빛 번짐, 종이 질감 | `js/post.js`의 `glow`, `paper` |

AnimeGANv3 모델은 비상업적 용도로만 쓸 수 있습니다. `THIRD_PARTY_LICENSES.txt`를 확인하세요.
