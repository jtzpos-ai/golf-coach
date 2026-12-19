import { useState } from 'preact/hooks';

/** How to film so the analysis works (spec §11). Shown as a sheet. */
export function FilmingGuide({ onClose }: { onClose: () => void }) {
  return (
    <div class="sheet" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="sheet-body guide">
        <h2>怎麼拍才分析得準</h2>

        <h3>手機擺放</h3>
        <ul>
          <li>手機<strong>固定</strong>在腳架或球袋上，不要手持</li>
          <li>高度大約在<strong>腰部</strong>，距離約 <strong>3 公尺</strong></li>
          <li>直拍；人站在畫面中間，<strong>全身</strong>入鏡，包含腳和舉起的球桿</li>
          <li>上桿頂點和收桿時，身體與球桿都不要超出畫面</li>
        </ul>

        <h3>兩種角度</h3>
        <div class="guide-angles">
          <div>
            <strong>後方</strong>
            <p>手機在身後，對準目標方向（手機、人、目標在一直線上）。看身體站起來、手的路徑、頭有沒有動。</p>
          </div>
          <div>
            <strong>正面</strong>
            <p>手機對著胸口，和目標方向垂直。看重心移動、臀部和頭的左右位置、左手臂。</p>
          </div>
        </div>

        <h3>錄影</h3>
        <ul>
          <li>可以<strong>一路錄完整場練習</strong>，App 會自動找出每一次揮桿</li>
          <li>60fps 就可以；用「慢動作」拍更好</li>
          <li>每次盡量用<strong>相同的位置和距離</strong>，前後比較才準</li>
          <li>光線充足、背景不要有人走來走去</li>
        </ul>

        <h3>幫 Bernice 或 Junho 拍時</h3>
        <ul>
          <li>匯入時在「這些揮桿是誰的？」選被拍的人</li>
          <li>分析完可以在揮桿頁按「分享」，用 LINE 傳影片和文字摘要</li>
        </ul>

        <button class="primary" onClick={onClose}>知道了</button>
      </div>
    </div>
  );
}

/** A small link that opens the guide. */
export function GuideLink() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button class="link guide-link" onClick={() => setOpen(true)}>📷 怎麼拍才分析得準？</button>
      {open && <FilmingGuide onClose={() => setOpen(false)} />}
    </>
  );
}
