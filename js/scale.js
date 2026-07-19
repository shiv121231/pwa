/**
 * scale.js
 * Fits the fixed 1920x1080 #app-stage into whatever the real viewport is
 * (phone, tablet, split-screen, foldable, rotated, etc.), uniformly scaled
 * and centered -- see the comment above #app-stage in css/style.css for why
 * this approach was chosen over rewriting the TV layout as fluid CSS.
 */
(function () {
    var STAGE_W = 1920;
    var STAGE_H = 1080;

    function applyScale() {
        var stage = document.getElementById('app-stage');
        if (!stage) return;

        var vw = window.innerWidth;
        var vh = window.innerHeight;
        var scale = Math.min(vw / STAGE_W, vh / STAGE_H);

        var offsetX = (vw - STAGE_W * scale) / 2;
        var offsetY = (vh - STAGE_H * scale) / 2;

        stage.style.transform =
            'translate(' + offsetX + 'px, ' + offsetY + 'px) scale(' + scale + ')';
    }

    window.addEventListener('resize', applyScale);
    window.addEventListener('orientationchange', applyScale);
    document.addEventListener('DOMContentLoaded', applyScale);
    applyScale();
})();
