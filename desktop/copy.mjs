// 프로그램이 보여 줄 화면을 가져온다. 저장소 첫 폴더의 index.html(3D 콕 HTML)을 app.html로 복사한다
import fs from 'fs';
fs.copyFileSync(new URL('../index.html', import.meta.url), new URL('app.html', import.meta.url));
