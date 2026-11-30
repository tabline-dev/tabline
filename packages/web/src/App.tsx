import type { Project } from '@tracker/core/types';
import { useState, useSyncExternalStore } from 'react';
import { listProjects } from './api/client.ts';
import { hasToken, subscribeToken } from './api/token.ts';
import { useLive } from './api/use-live.ts';
import { Board } from './components/Board.tsx';
import { CardPanel } from './components/CardPanel.tsx';
import { LiveStatus } from './components/LiveStatus.tsx';
import { NewCardForm } from './components/NewCardForm.tsx';
import { ProjectPicker } from './components/ProjectPicker.tsx';
import { SignInNotice } from './components/SignInNotice.tsx';
import { useOpenCard } from './use-open-card.ts';

export function App() {
  const signedIn = useSyncExternalStore(subscribeToken, hasToken);
  return signedIn ? <Workspace /> : <SignInNotice />;
}

function Workspace() {
  const [projectId, setProjectId] = useState<number | null>(null);
  const [openCardId, openCard] = useOpenCard();
  const projects = useLive('projects', listProjects);
  const [knownProjects, setKnownProjects] = useState<readonly Project[] | null>(null);
  if (projects.status === 'ready' && projects.value !== knownProjects) {
    setKnownProjects(projects.value);
  }
  const projectList = knownProjects ?? [];
  return (
    <div className="app">
      <header className="topbar">
        <h1 className="logo">tracker</h1>
        <ProjectPicker projects={projectList} projectId={projectId} onChange={setProjectId} />
        {knownProjects !== null && (
          <NewCardForm projects={projectList} preferredProjectId={projectId} onCreated={openCard} />
        )}
        <LiveStatus live={projects} />
      </header>
      <main>
        <Board projectId={projectId} onOpen={openCard} />
      </main>
      {openCardId !== null && (
        <CardPanel
          key={openCardId}
          cardId={openCardId}
          onClose={() => {
            openCard(null);
          }}
        />
      )}
    </div>
  );
}
