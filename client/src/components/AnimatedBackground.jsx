import './animatedBackground.css';

export default function AnimatedBackground({ subdued = false }) {
  return (
    <div className={`animated-background${subdued ? ' animated-background-subdued' : ''}`} aria-hidden="true">
      <div className="tide tide-teal" />
      <div className="tide tide-sage" />
      <div className="tide tide-mist" />
    </div>
  );
}
