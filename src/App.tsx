import { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  ProjectItem, 
  Folder 
} from './types';
import { 
  fetchGitHubRepos, 
  getFolders, 
  saveFolder, 
  deleteFolder, 
  saveFoldersOrder,
  setProjectFolder,
  getPinnedIds,
  getHiddenProjectIds,
  hideProject,
  unhideProject,
  togglePinnedId,
  getCollapsedFolders,
  toggleCollapsedFolder,
  setCustomDescription,
  getProjectOrder,
  saveProjectOrder,
  triggerAutoCloudSave,
  syncWithCloudOnStartup,
  onSyncStatusChange,
  downloadBackupConfigFile,
  restoreBackupConfigFile,
  getCachedProjects
} from './services/github';
import { Header } from './components/Header';
import { FolderTabs } from './components/FolderTabs';
import { ProjectRow } from './components/ProjectRow';
import { 
  Loader2, 
  FolderOpen, 
  ChevronRight,
  Folder as FolderIcon
} from 'lucide-react';

const DEFAULT_USERNAME = 'hanb0303';

export function App() {
  const [username, setUsername] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('user') || DEFAULT_USERNAME;
  });

  // Instant 0ms cached projects initialization
  const initialCached = useMemo(() => {
    const cached = getCachedProjects(username);
    const savedOrder = getProjectOrder();
    if (savedOrder.length > 0 && cached.length > 0) {
      const orderMap = new Map(savedOrder.map((id, index) => [id, index]));
      cached.sort((a, b) => {
        const orderA = orderMap.has(String(a.id)) ? orderMap.get(String(a.id))! : 9999;
        const orderB = orderMap.has(String(b.id)) ? orderMap.get(String(b.id))! : 9999;
        return orderA - orderB;
      });
    }
    const hidden = getHiddenProjectIds();
    return cached.filter(p => !hidden.includes(String(p.id)));
  }, [username]);

  const [projects, setProjects] = useState<ProjectItem[]>(() => initialCached);
  const [folders, setFolders] = useState<Folder[]>(getFolders());
  const [activeFolderId, setActiveFolderId] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(() => initialCached.length === 0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // Pinned (Favorites)
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => getPinnedIds());

  // Hidden Projects
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => getHiddenProjectIds());
  const [showHiddenModal, setShowHiddenModal] = useState<boolean>(false);

  // Collapsed folders in All view
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>(() => getCollapsedFolders());

  // Dark Mode
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('gitdeploy_dark_mode');
    return saved !== null ? saved === 'true' : false;
  });

  // Listen to background cloud auto-save events
  useEffect(() => {
    return onSyncStatusChange(setSyncStatus);
  }, []);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('gitdeploy_dark_mode', String(darkMode));
  }, [darkMode]);

  // Load repository data
  const loadData = async (targetUser: string, force = false) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const repos = await fetchGitHubRepos(targetUser, force);
      
      // Apply saved project order if available
      const savedOrder = getProjectOrder();
      if (savedOrder.length > 0) {
        const orderMap = new Map(savedOrder.map((id, index) => [id, index]));
        repos.sort((a, b) => {
          const orderA = orderMap.has(String(a.id)) ? orderMap.get(String(a.id))! : 9999;
          const orderB = orderMap.has(String(b.id)) ? orderMap.get(String(b.id))! : 9999;
          return orderA - orderB;
        });
      }
      setProjects(repos);
    } catch (err: any) {
      setErrorMsg(err.message || '데이터를 불러오지 못했습니다.');
    } finally {
      setIsLoading(false);
    }
  };

  // Robust Sequential Startup: sync latest cloud config FIRST, then load repos
  useEffect(() => {
    // 1. Process ?token= query parameter if present to store write PAT
    const params = new URLSearchParams(window.location.search);
    const tokenParam = params.get('token');
    if (tokenParam) {
      localStorage.setItem('gitdeploy_gh_pat', tokenParam.trim());
      params.delete('token');
      const newUrl = window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
      window.history.replaceState({}, '', newUrl);
    }

    let isMounted = true;

    async function init() {
      const hasInitial = initialCached.length > 0;
      if (!hasInitial) {
        setIsLoading(true);
      }
      setErrorMsg(null);

      try {
        // Parallel non-blocking fetch: cloud sync + repos simultaneously!
        const [remote, repos] = await Promise.all([
          syncWithCloudOnStartup(),
          fetchGitHubRepos(username, false)
        ]);

        if (!isMounted) return;

        if (remote) {
          if (Array.isArray(remote.folders) && remote.folders.length > 0) {
            setFolders(remote.folders);
          }
          if (Array.isArray(remote.pinnedIds)) {
            setPinnedIds(remote.pinnedIds);
          }
          if (Array.isArray(remote.hiddenProjectIds)) {
            setHiddenIds(remote.hiddenProjectIds);
          }
        }

        const savedOrder = getProjectOrder();
        if (savedOrder.length > 0) {
          const orderMap = new Map(savedOrder.map((id, index) => [id, index]));
          repos.sort((a, b) => {
            const orderA = orderMap.has(String(a.id)) ? orderMap.get(String(a.id))! : 9999;
            const orderB = orderMap.has(String(b.id)) ? orderMap.get(String(b.id))! : 9999;
            return orderA - orderB;
          });
        }
        setProjects(repos);
      } catch (e: any) {
        console.warn('Initial load notice:', e);
        if (!hasInitial) {
          setErrorMsg(e.message || '데이터를 불러오지 못했습니다.');
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    init();

    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.set('user', username);
    window.history.replaceState({}, '', currentUrl.toString());

    return () => {
      isMounted = false;
    };
  }, [username]);

  // Manual Refresh Handler: pulls latest cloud config AND forces repo re-fetch
  const handleManualRefresh = useCallback(async () => {
    setIsLoading(true);
    try {
      const remote = await syncWithCloudOnStartup();
      if (remote) {
        if (Array.isArray(remote.folders) && remote.folders.length > 0) {
          setFolders(remote.folders);
        }
        if (Array.isArray(remote.pinnedIds)) {
          setPinnedIds(remote.pinnedIds);
        }
        if (Array.isArray(remote.hiddenProjectIds)) {
          setHiddenIds(remote.hiddenProjectIds);
        }
      }
      await loadData(username, true);
    } catch (e) {
      console.warn('Manual refresh failed:', e);
    } finally {
      setIsLoading(false);
    }
  }, [username]);

  // Backup & Restore Handlers
  const handleBackup = useCallback(() => {
    downloadBackupConfigFile();
  }, []);

  const handleRestore = useCallback(async (file: File) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const restored = await restoreBackupConfigFile(file);
      if (restored.folders) setFolders(restored.folders);
      if (restored.pinnedIds) setPinnedIds(restored.pinnedIds);
      if (restored.hiddenProjectIds) setHiddenIds(restored.hiddenProjectIds);
      await loadData(username, true);
    } catch (err: any) {
      setErrorMsg(err.message || '백업 복원에 실패했습니다.');
    } finally {
      setIsLoading(false);
    }
  }, [username]);

  // Hide / Unhide Project
  const handleHideProject = useCallback((projectId: string | number) => {
    const updated = hideProject(projectId);
    setHiddenIds(updated);
    triggerAutoCloudSave();
  }, []);

  const handleUnhideProject = useCallback((projectId: string | number) => {
    const updated = unhideProject(projectId);
    setHiddenIds(updated);
    triggerAutoCloudSave();
  }, []);

  // Folder Operations (Memoized with useCallback)
  const handleAddFolder = useCallback((name: string) => {
    const newFolder: Folder = {
      id: `folder-${Date.now()}`,
      name,
    };
    const updated = saveFolder(newFolder);
    setFolders(updated);
    setActiveFolderId(newFolder.id);
    triggerAutoCloudSave();
  }, []);

  const handleDeleteFolder = useCallback((id: string) => {
    const updated = deleteFolder(id);
    setFolders(updated);
    setActiveFolderId(prev => (prev === id ? 'all' : prev));
    setProjects(prev => prev.map(p => {
      if (p.folderId === id) {
        setProjectFolder(p.id, 'default');
        return { ...p, folderId: 'default' };
      }
      return p;
    }));
    triggerAutoCloudSave();
  }, []);

  const handleReorderFolders = useCallback((newFolders: Folder[]) => {
    setFolders(newFolders);
    saveFoldersOrder(newFolders);
    triggerAutoCloudSave();
  }, []);

  const handleProjectFolderChange = useCallback((projectId: string | number, newFolderId: string) => {
    setProjectFolder(projectId, newFolderId);
    setProjects(prev => prev.map(p => {
      if (String(p.id) === String(projectId)) {
        return { ...p, folderId: newFolderId };
      }
      return p;
    }));
    triggerAutoCloudSave();
  }, []);

  // Drag & drop project reordering
  const handleReorderProject = useCallback((sourceId: string | number, targetId: string | number) => {
    setProjects(prev => {
      const sourceIndex = prev.findIndex(p => String(p.id) === String(sourceId));
      const targetIndex = prev.findIndex(p => String(p.id) === String(targetId));
      if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) return prev;

      const updated = [...prev];
      const [moved] = updated.splice(sourceIndex, 1);
      updated.splice(targetIndex, 0, moved);

      saveProjectOrder(updated.map(p => p.id));
      triggerAutoCloudSave();
      return updated;
    });
  }, []);

  // Pin Toggle: pins item and moves it to the top of its folder
  const handleTogglePin = useCallback((projectId: string | number) => {
    const updated = togglePinnedId(projectId);
    setPinnedIds(updated);
    const isNowPinned = updated.includes(String(projectId));

    setProjects(prev => {
      const updatedProjects = prev.map(p => {
        if (String(p.id) === String(projectId)) {
          return { ...p, isPinned: isNowPinned };
        }
        return p;
      });

      // If newly pinned, move it to the top of its folder in project order
      if (isNowPinned) {
        const itemIdx = updatedProjects.findIndex(p => String(p.id) === String(projectId));
        if (itemIdx > -1) {
          const [pinnedItem] = updatedProjects.splice(itemIdx, 1);
          const firstInFolderIdx = updatedProjects.findIndex(
            p => (p.folderId || 'default') === (pinnedItem.folderId || 'default')
          );
          if (firstInFolderIdx > -1) {
            updatedProjects.splice(firstInFolderIdx, 0, pinnedItem);
          } else {
            updatedProjects.unshift(pinnedItem);
          }
          saveProjectOrder(updatedProjects.map(p => p.id));
        }
      }
      return updatedProjects;
    });
    triggerAutoCloudSave();
  }, []);

  // Folder Collapse Toggle
  const handleToggleCollapse = useCallback((folderId: string) => {
    const updated = toggleCollapsedFolder(folderId);
    setCollapsedFolders(updated);
  }, []);

  // Description Change
  const handleDescriptionChange = useCallback((projectId: string | number, newDesc: string) => {
    setCustomDescription(projectId, newDesc);
    setProjects(prev => prev.map(p => {
      if (String(p.id) === String(projectId)) {
        return { ...p, description: newDesc };
      }
      return p;
    }));
    triggerAutoCloudSave();
  }, []);

  // Always show deployed projects
  const deployedProjects = useMemo(() => {
    return projects.filter(p => !!p.deployUrl && !hiddenIds.includes(String(p.id)));
  }, [projects, hiddenIds]);

  // Counts per folder
  const projectCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    folders.forEach(f => {
      counts[f.id] = 0;
    });

    deployedProjects.forEach(p => {
      counts.all = (counts.all || 0) + 1;
      const fId = p.folderId || 'default';
      counts[fId] = (counts[fId] || 0) + 1;
    });

    return counts;
  }, [deployedProjects, folders]);

  const hiddenProjects = useMemo(() => {
    return projects.filter(p => hiddenIds.includes(String(p.id)));
  }, [projects, hiddenIds]);

  // Total Deployed
  const totalDeployed = deployedProjects.length;

  // Filtered projects with pinned items at the top
  const filteredProjects = useMemo(() => {
    const list = deployedProjects.filter(p => {
      if (activeFolderId !== 'all') {
        const currentFId = p.folderId || 'default';
        if (currentFId !== activeFolderId) return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchName = p.name.toLowerCase().includes(q);
        const matchDesc = p.description.toLowerCase().includes(q);
        const matchLang = p.language?.toLowerCase().includes(q);
        if (!matchName && !matchDesc && !matchLang) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const pinA = pinnedIds.includes(String(a.id)) ? 1 : 0;
      const pinB = pinnedIds.includes(String(b.id)) ? 1 : 0;
      return pinB - pinA;
    });
  }, [deployedProjects, activeFolderId, search, pinnedIds]);

  // Grouped by folder for 'all' view (with pinned items at the top of each folder)
  const groupedByFolder = useMemo(() => {
    if (activeFolderId !== 'all') return [];

    const groupMap = new Map<string, ProjectItem[]>();
    folders.filter(f => f.id !== 'all').forEach(f => {
      groupMap.set(f.id, []);
    });

    filteredProjects.forEach(p => {
      const fId = p.folderId || 'default';
      if (!groupMap.has(fId)) {
        groupMap.set(fId, []);
      }
      groupMap.get(fId)!.push(p);
    });

    return folders
      .filter(f => f.id !== 'all')
      .map(f => ({
        folder: f,
        items: (groupMap.get(f.id) || []).sort((a, b) => {
          const pinA = pinnedIds.includes(String(a.id)) ? 1 : 0;
          const pinB = pinnedIds.includes(String(b.id)) ? 1 : 0;
          return pinB - pinA;
        }),
      }))
      .filter(g => g.items.length > 0);
  }, [filteredProjects, folders, activeFolderId, pinnedIds]);

  return (
    <div className="min-h-screen bg-[#F9FAFB] dark:bg-[#0E1015] text-gray-900 dark:text-white transition-colors duration-200">
      
      {/* Sleek Minimal Header */}
      <Header
        username={username}
        onUsernameChange={setUsername}
        search={search}
        onSearchChange={setSearch}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode(!darkMode)}
        onRefresh={handleManualRefresh}
        isLoading={isLoading}
        totalDeployed={totalDeployed}
        syncStatus={syncStatus}
        onBackup={handleBackup}
        onRestore={handleRestore}
      />

      <main className="max-w-6xl mx-auto px-3.5 sm:px-8 py-4 sm:py-8 space-y-4 sm:space-y-6">
        
        {/* Error notice */}
        {errorMsg && (
          <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-sm font-medium border border-rose-100 dark:border-rose-900/40">
            {errorMsg}
          </div>
        )}

        {/* Folder Navigation Tabs */}
        <div className="flex items-center justify-between gap-4">
          <FolderTabs
            folders={folders}
            activeFolderId={activeFolderId}
            onSelectFolder={setActiveFolderId}
            onAddFolder={handleAddFolder}
            onDeleteFolder={handleDeleteFolder}
            onReorderFolders={handleReorderFolders}
            onDropProjectOnFolder={handleProjectFolderChange}
            projectCounts={projectCounts}
          />
        </div>

        {/* Content Section */}
        {isLoading ? (
          <div className="py-32 flex flex-col items-center justify-center space-y-3">
            <Loader2 className="w-7 h-7 text-blue-600 animate-spin" />
            <p className="text-sm font-medium text-gray-400">프로젝트 목록을 불러오는 중</p>
          </div>
        ) : filteredProjects.length > 0 ? (
          
          /* When viewing 'all' folder -> Accordion Folder Grouping */
          activeFolderId === 'all' && !search.trim() ? (
            <div className="space-y-6">
              {groupedByFolder.map(({ folder, items }) => {
                const isCollapsed = !!collapsedFolders[folder.id];

                return (
                  <div key={folder.id} className="space-y-2.5">
                    
                    {/* Accordion Header */}
                    <button
                      type="button"
                      onClick={() => handleToggleCollapse(folder.id)}
                      className="w-full flex items-center justify-between py-1 px-1 group cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-2">
                        <ChevronRight className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${isCollapsed ? '' : 'rotate-90'}`} />
                        <FolderIcon className="w-4 h-4 text-blue-500" />
                        <span className="font-bold text-base text-gray-900 dark:text-white">
                          {folder.name}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-gray-200/60 dark:bg-white/10 text-gray-500 dark:text-gray-400 font-semibold">
                          {items.length}
                        </span>
                      </div>
                      <span className="text-xs font-medium text-gray-400 group-hover:text-gray-600 dark:group-hover:text-gray-200 transition-colors">
                        {isCollapsed ? '펼치기' : '접기'}
                      </span>
                    </button>

                    {/* Folder Items (Compact List Rows with Drag and Drop) */}
                    {!isCollapsed && (
                      <div className="space-y-2">
                        {items.map((project) => (
                          <ProjectRow
                            key={project.id}
                            project={project}
                            folders={folders}
                            onFolderChange={handleProjectFolderChange}
                            onTogglePin={handleTogglePin}
                            onDescriptionChange={handleDescriptionChange}
                            onReorderProject={handleReorderProject}
                            onHideProject={handleHideProject}
                          />
                        ))}
                      </div>
                    )}

                  </div>
                );
              })}
            </div>
          ) : (
            /* Single Folder View or Search Active */
            <div className="space-y-2">
              {filteredProjects.map((project) => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  folders={folders}
                  onFolderChange={handleProjectFolderChange}
                  onTogglePin={handleTogglePin}
                  onDescriptionChange={handleDescriptionChange}
                  onReorderProject={handleReorderProject}
                  onHideProject={handleHideProject}
                />
              ))}
            </div>
          )

        ) : (
          <div className="py-24 text-center rounded-3xl bg-white dark:bg-[#1c1e24] border border-gray-100 dark:border-white/5 p-8">
            <FolderOpen className="w-10 h-10 mx-auto text-gray-300 dark:text-neutral-600 mb-3" />
            <p className="text-base font-bold text-gray-900 dark:text-white">이 폴더에 배포된 프로젝트가 없습니다</p>
            <p className="text-xs text-gray-400 mt-1">다른 폴더를 선택하거나 프로젝트를 드래그해서 이 폴더로 옮겨보세요.</p>
          </div>
        )}

        {/* Hidden Projects Manage Link & Modal */}
        {hiddenProjects.length > 0 && (
          <div className="pt-4 pb-8 flex justify-center">
            <button
              type="button"
              onClick={() => setShowHiddenModal(true)}
              className="text-xs font-medium text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
            >
              대시보드에서 숨긴 프로젝트 ({hiddenProjects.length}개) 관리
            </button>
          </div>
        )}

        {showHiddenModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in duration-150">
            <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1a1c23] shadow-2xl border border-gray-100 dark:border-white/10 p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-white/5">
                <h3 className="text-base font-bold text-gray-900 dark:text-white">숨긴 프로젝트 목록</h3>
                <button
                  type="button"
                  onClick={() => setShowHiddenModal(false)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-sm font-semibold"
                >
                  닫기
                </button>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {hiddenProjects.map(hp => (
                  <div key={hp.id} className="flex items-center justify-between p-3 rounded-2xl bg-gray-50 dark:bg-white/5 border border-gray-100 dark:border-white/5">
                    <div>
                      <p className="text-sm font-bold text-gray-900 dark:text-white">{hp.name}</p>
                      <p className="text-xs text-gray-400 line-clamp-1">{hp.description || '설명 없음'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUnhideProject(hp.id)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white transition-colors"
                    >
                      다시 표시
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>


    </div>
  );
}

export default App;
