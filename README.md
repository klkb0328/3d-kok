<h1 align="center">3D 콕</h1>

<p align="center">
  <a href="README.en.md"><img src="images/ko/to_english.png" alt="Read in English" height="80"></a>
</p>

요약하면 3D 모델에서 고칠 곳을 콕 찍어 번호로 알려주는 툴입니다.

사람끼리는 화면을 손으로 짚어 주면 되지만, AI로 리소스를 수정해야 할 경우 구체적인 위치를 알려주기 쉽지 않잖아요. 그럴 때 위치를 콕 짚어서 주면 좋지 않을까 해서 만들었고, 나름 쓸 만한 거 같아서 공유합니다.

수정은 자유고, MIT 라이선스에만 맞춰주세요 (라이선스만 남기기).

<p align="center">
  <a href="https://klkb0328.github.io/3d-kok/"><img src="images/ko/try_ko.png" alt="바로 써 보기 (설치 없이 브라우저에서)" height="80"></a>
  &nbsp;
  <a href="https://github.com/klkb0328/3d-kok/releases/latest/download/3d-kok-portable.exe"><img src="images/ko/win_ko.png" alt="윈도우용 받기 (설치 없이 두 번 눌러 열기)" height="80"></a>
</p>

- **바로 써 보기**는 PC의 크롬에서 열어주세요.
- **윈도우용**은 인터넷 없이 쓰거나, 저장할 때마다 같은 작업 파일에 바로 덮어쓰고 싶을 때 쓰세요. 서명을 안 한 프로그램이라 처음 열 때 파란 경고 창이 뜰 수 있어요. 그때는 "추가 정보"를 누르고 "실행"을 누르세요.
- 어느 쪽이든 모델은 본인 컴퓨터 안에서만 열립니다.

![모델을 클릭해 번호를 찍고, 칠하고, 내보내는 모습](images/ko/demo.gif)

## 쓰는 법

### 1. 모델을 끌어다 놓기

GLB 파일을 창에 놓으면 열려요 (FBX나 OBJ는 블렌더 같은 데서 GLB로 바꿔 주세요). 모델이 없으면 처음에 떠 있는 예시로 해 봐도 돼요.

![GLB 파일을 창에 끌어다 놓는 모습](images/ko/1_open.jpg)

### 2. 이상한 곳을 콕 찍고 메모하기

3D 모델을 돌려 가며 찍어도 되고, 오른쪽에 부위별로 펼친 그림에서 찍어도 돼요. 넓은 곳은 "칠하기"로 문지르세요. 왼쪽과 오른쪽은 보는 사람이 아니라 모델 기준이에요.

![왼쪽 눈을 찍고 메모를 적은 모습](images/ko/2_pin.jpg)

### 3. 내보내서 전달하기

오른쪽 위 "내보내기"를 누르면 번호가 찍힌 그림과 글이 만들어져요. 고쳐 줄 AI 채팅에 붙이거나, 압축 파일로 받아서 고쳐 줄 사람에게 보내세요.

![내보내기 창](images/ko/3_export.jpg)

나중에 이어서 하려면 "작업 저장"을 누르세요. 모자나 옷이 앞을 가리면 "앞에 있는 것 숨기기"로 잠깐 치울 수 있어요. 나머지 기능과 단축키는 툴 안의 **?** 단추에 다 있어요.

## 번호로 짚은 곳을 고친 결과

제가 AI로 뽑은 모델이에요. 위가 번호로 짚은 곳이고, 아래가 그 네 군데를 고친 뒤예요. 고치는 건 따로 했어요. 3D 콕은 어디를 고칠지 짚어서 알려주는 데까지만 해요.

![고치기 전과 고친 뒤](images/ko/compare.jpg)

## AI에게 검수를 맡길 때

클로드처럼 파일을 받아서 명령을 실행할 수 있는 AI라면, [index.html](https://github.com/klkb0328/3d-kok/raw/main/index.html)을 받아서(링크를 오른쪽 클릭하고 "다른 이름으로 링크 저장") 모델과 같이 주고 "이걸로 검수해 줘"라고 하면 돼요. 이 HTML은 화면이면서 명령으로도 돌아가고, 맨 앞에 AI가 읽을 사용법이 들어 있어요. AI는 이런 명령을 써요.

```
node index.html 검수 모델.glb
```

AI가 찍은 번호는 작업 파일(.kok)로 나와서 사람이 툴로 열어 보고 고칠 수 있어요. 이때는 모델을 그 AI에게 직접 주는 거니까, 밖에 보여 주면 안 되는 모델이면 조심하세요. 저절로 찾는 것은 덤이에요. 놓치는 것이 있으니 눈으로 한 번 더 봐 주세요.

## 아직 약한 곳

- 사람 모양이 아닌 물건은 부위 이름이 엉뚱하게 붙을 수 있어요. "부위 나누기"에서 고칠 수 있어요.
- 펼친 그림을 많이 돌리면 이름표가 옆 부위를 가리킬 때가 있어요.
- 크롬에서만 확인했어요. 맥, 다른 브라우저, 폰은 확인하지 못했어요.
- 윈도우 프로그램은 리눅스에서 윈도우를 흉내 낸 환경으로 시험했어요.

## 라이선스

[MIT](LICENSE)예요. 고쳐 써도 되고 상업적으로 써도 상관없어요. 저작권 표시와 라이선스 글만 남겨 주세요.

안에 들어 있는 것: [Pretendard](https://github.com/orioncactus/pretendard) (OFL-1.1), [Draco](https://github.com/google/draco) (Apache-2.0), [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT), [jpeg-js](https://github.com/jpeg-js/jpeg-js) (BSD-3-Clause), [Electron](https://github.com/electron/electron) (MIT, 윈도우 프로그램에만). 라이선스 글은 [licenses](licenses) 폴더에 있어요. 예시 모델은 이 툴을 위해 코드로 만든 거예요.

---

취미로 만든 거라 답이 늦을 수 있어요. 버그나 의견은 [Issues](https://github.com/klkb0328/3d-kok/issues)에 편하게 남겨주세요.

만든 사람: G9
