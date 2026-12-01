import { motion } from 'framer-motion';

import loginArt from './assets/workflow-login.webp';
import { workspaces } from './workspaces.js';

export default function Intro({ title, description, variant = 'workspace', role = 'author', context, children }) {
  const { art, icon: Icon } = workspaces[role];
  const illustration = variant === 'login' ? loginArt : art;
  return (
    <section className={`intro intro--${variant}`} data-role={role} aria-labelledby="page-title">
      <div className="intro-copy">
        {context && <p className="intro-context"><Icon size={15} aria-hidden="true" /> {context}</p>}
        <h1 id="page-title" tabIndex={-1}>{title}</h1>
        <p className="intro-description">{description}</p>
        {children && <div className="intro-actions">{children}</div>}
      </div>
      <div className="intro-visual" aria-hidden="true">
        <motion.img className="intro-art" src={illustration} alt="" width={900} height={900}
          initial={{ opacity: 0, x: 18, y: 12, scale: .98 }}
          animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
          transition={{ duration: .5, ease: [0.22, 1, 0.36, 1] }} />
      </div>
    </section>
  );
}
