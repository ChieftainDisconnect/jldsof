// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
/**
 * The orb.
 *
 * Four layers over one another: a bloom that spills onto the page, a swirl of
 * colour that turns inside the sphere, a rim that gives it an edge, and a
 * specular highlight that fixes where the light is coming from. Everything is
 * CSS, in `globals.css` under `sift-orb`.
 *
 * A shader would do this too, and the WebGL version of it is genuinely lovely,
 * but it costs three.js and a renderer on the first screen of the app for one
 * decorative sphere. Gradients and a blur land in the same place for nothing.
 */
export function Orb({ className = "" }: { className?: string }) {
  return (
    <div className={`sift-orb ${className}`} aria-hidden>
      <div className="sift-orb-body">
        <div className="sift-orb-swirl" />
        <div className="sift-orb-gloss" />
      </div>
    </div>
  );
}
