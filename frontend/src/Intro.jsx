import briefCubes from './assets/brief-cubes.webp';

export default function Intro({ title, description, children }) {
  return (
    <section className="intro" aria-labelledby="page-title">
      <div className="shell intro-inner">
        <img className="intro-art" src={briefCubes} alt="" width={679} height={720} />
        <div className="intro-copy">
          <h1 id="page-title" tabIndex={-1}>{title}</h1>
          <p>{description}</p>
          {children}
        </div>
      </div>
    </section>
  );
}
