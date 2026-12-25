import React, { useId, useState, ReactNode } from "react";

export interface SubTab {
  id: string;
  label: string;
  headerIcon?: string;
  headerTitle?: string;
  content: ReactNode;
}

export interface SubTabHostProps {
  tabs: SubTab[];
  defaultTab?: string;
  leftPanel?: ReactNode;
  contentStyle?: React.CSSProperties;
}

export interface SubTabHeaderProps {
  title: string;
  icon?: string;
}

export const SubTabHeader = function(props: SubTabHeaderProps) {
  return (
    <div className="tab-pane-header">
      <h3>
        {props.icon && (
          <>
            <i className={`fa-solid ${props.icon}`}/>&nbsp;
          </>
        )}
        {props.title}
      </h3>
    </div>
  );
}

export interface SubTabContentProps {
  children: ReactNode;
}

export const SubTabContent = function(props: SubTabContentProps) {
  return (
    <div className="tab-pane-content relative">
      {props.children}
    </div>
  );
}

export const SubTabHost: React.FC<SubTabHostProps> = ({
  tabs,
  defaultTab,
  leftPanel,
  contentStyle = {}
}) => {
  const [selectedTab, setSelectedTab] = useState<string>(defaultTab || tabs[0]?.id || '');
  const id = useId();

  /** Arrows, Home and End move along the tabs, as in any tab list. */
  const onTabKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex((tab) => tab.id === selectedTab);
    const next = e.key === 'ArrowRight' ? at + 1
      : e.key === 'ArrowLeft' ? at - 1 + tabs.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? tabs.length - 1 : undefined;
    if (next === undefined || !tabs.length) return;
    e.preventDefault();
    const index = next % tabs.length;
    setSelectedTab(tabs[index].id);
    (e.currentTarget.children[index] as HTMLElement | undefined)?.focus();
  };

  return (
    <div style={{ height: '100%' }}>
      <div className="vertical-tabs" style={{ height: '100%' }}>
        <div className="vertical-tabs-nav">
          <div className="sub-tab-list" role="tablist" onKeyDown={onTabKey}>
            {tabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${id}-tab-${tab.id}`}
                aria-selected={selectedTab === tab.id}
                aria-controls={`${id}-panel-${tab.id}`}
                tabIndex={selectedTab === tab.id ? 0 : -1}
                className={`sub-tab-list__tab ${selectedTab === tab.id ? 'active' : ''}`}
                onClick={() => setSelectedTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <div className="vertical-tabs-container">
          {leftPanel && (
            <div className="editor-3d-preview" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: '50%' }}>
              {leftPanel}
            </div>
          )}
          <div
            id="editor-content"
            className="tabs"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: leftPanel ? '50%' : 0,
              right: 0,
              overflowY: 'auto',
              ...contentStyle
            }}
          >
            {tabs.map(tab => (
              <div
                key={tab.id}
                role="tabpanel"
                id={`${id}-panel-${tab.id}`}
                aria-labelledby={`${id}-tab-${tab.id}`}
                className="tab-pane"
                style={{ display: selectedTab === tab.id ? 'block' : 'none' }}
              >
                {(tab.headerIcon || tab.headerTitle) && (
                  <SubTabHeader icon={tab.headerIcon || ''} title={tab.headerTitle || ''} />
                )}
                <SubTabContent>{tab.content}</SubTabContent>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

