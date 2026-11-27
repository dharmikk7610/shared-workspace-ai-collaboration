import { createContext, useContext } from 'react';
import { workspaceApi } from '../services/api';
import { useFetch } from '../hooks/useFetch';

const WorkspacesContext = createContext(null);

/** The signed-in user's workspaces, shared by the sidebar, dashboard and modals. */
export function WorkspacesProvider({ children }) {
  const { data, loading, error, reload } = useFetch(() => workspaceApi.list(), []);
  return (
    <WorkspacesContext.Provider value={{ workspaces: data || [], loading, error, reload }}>{children}</WorkspacesContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useWorkspaces = () => useContext(WorkspacesContext);
