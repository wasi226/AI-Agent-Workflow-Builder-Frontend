import { useEffect, useMemo, useState } from 'react';
import './index.css';

const defaultUserMap = {
  'org-a': 'u1',
  'org-b': 'u4',
};

const triggerOptions = ['manual', 'webhook'];

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';

async function graphqlRequest(query, variables = {}) {
  const response = await fetch(`${API_BASE_URL}/graphql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });

  const data = await response.json();
  if (data.errors && data.errors.length) {
    throw new Error(data.errors[0].message || 'GraphQL request failed');
  }

  return data.data;
}

function App() {
  const [orgs, setOrgs] = useState([]);
  const [selectedOrgId, setSelectedOrgId] = useState('org-a');
  const [selectedUserId, setSelectedUserId] = useState(defaultUserMap['org-a']);
  const [workflows, setWorkflows] = useState([]);
  const [activeWorkflowId, setActiveWorkflowId] = useState('wf-1');
  const [runLog, setRunLog] = useState([]);
  const [paused, setPaused] = useState(false);
  const [currentRun, setCurrentRun] = useState(null);
  const [stepRuns, setStepRuns] = useState([]);
  const [triggerType, setTriggerType] = useState('manual');
  const [message, setMessage] = useState('');

  const selectedOrg = orgs.find((org) => org.id === selectedOrgId) || orgs[0];
  const selectedUser = selectedOrg?.users?.find((user) => user.id === selectedUserId) || selectedOrg?.users?.[0];
  const userRole = selectedUser?.role || 'owner';

  const workflow = useMemo(
    () => workflows.find((item) => item.id === activeWorkflowId) || workflows[0],
    [workflows, activeWorkflowId]
  );

  useEffect(() => {
    graphqlRequest(`
      query GetOrganizations {
        organizations {
          id
          name
          quotaLimit
          quotaUsed
          users {
            id
            role
          }
        }
      }
    `)
      .then((data) => {
        setOrgs(data.organizations || []);
      })
      .catch(() => setMessage('Backend unavailable. Start the backend service first.'));
  }, []);

  useEffect(() => {
    if (!selectedOrgId || !selectedUserId) return;

    graphqlRequest(
      `
        query GetWorkflows($orgId: String, $userId: String) {
          workflows(orgId: $orgId, userId: $userId) {
            id
            name
            triggerType
            orgId
            steps {
              id
              type
              name
              config
            }
          }
        }
      `,
      { orgId: selectedOrgId, userId: selectedUserId }
    )
      .then((data) => {
        const items = data.workflows || [];
        setWorkflows(items);
        if (items.length && !items.some((item) => item.id === activeWorkflowId)) {
          setActiveWorkflowId(items[0].id);
        }
      })
      .catch(() => {
        setWorkflows([]);
        setMessage('This user cannot access this organization.');
      });
  }, [selectedOrgId, selectedUserId, activeWorkflowId]);

  const refreshRuns = async () => {
    if (!currentRun?.id) return;
    const result = await graphqlRequest(
      `
        query GetRun($id: String!) {
          run(id: $id) {
            id
            workflowId
            orgId
            status
            triggerType
            stepRuns {
              id
              workflowStepId
              type
              name
              status
              output
            }
          }
        }
      `,
      { id: currentRun.id }
    );
    setStepRuns(result.run.stepRuns || []);
    setPaused(result.run.status === 'paused');
  };

  const runWorkflow = async (triggerMode = 'manual') => {
    if (!workflow || userRole === 'viewer') {
      setMessage('Viewer role cannot trigger a workflow.');
      return;
    }

    const result = await graphqlRequest(
      `
        mutation TriggerWorkflow($workflowId: String!, $userId: String!, $orgId: String!, $triggerType: String) {
          triggerWorkflow(workflowId: $workflowId, userId: $userId, orgId: $orgId, triggerType: $triggerType) {
            id
            workflowId
            orgId
            status
            triggerType
            stepRuns {
              id
              workflowStepId
              type
              name
              status
              output
            }
          }
        }
      `,
      {
        workflowId: workflow.id,
        userId: selectedUserId,
        orgId: selectedOrgId,
        triggerType: triggerMode,
      }
    );

    const run = result.triggerWorkflow;
    setCurrentRun(run);
    setStepRuns(run.stepRuns || []);
    setPaused(run.status === 'paused');
    setMessage(`Workflow started via ${triggerMode} trigger.`);

    const statuses = (run.stepRuns || []).map((step) => `${step.name}: ${step.status}`);
    setRunLog([
      'Workflow started',
      ...statuses,
      run.status === 'paused' ? 'Approval gate paused awaiting owner approval.' : 'Workflow completed',
    ]);
  };

  const approveCurrentStep = async () => {
    if (!currentRun || !stepRuns.length) return;
    const pausedStep = stepRuns.find((step) => step.status === 'paused');
    if (!pausedStep) return;

    const result = await graphqlRequest(
      `
        mutation ApproveWorkflow($runId: String!, $stepId: String!, $userId: String!, $orgId: String!) {
          approveWorkflow(runId: $runId, stepId: $stepId, userId: $userId, orgId: $orgId) {
            id
            status
            stepRuns {
              id
              workflowStepId
              type
              name
              status
              output
            }
          }
        }
      `,
      {
        runId: currentRun.id,
        stepId: pausedStep.workflowStepId,
        userId: selectedUserId,
        orgId: selectedOrgId,
      }
    );

    setPaused(false);
    setCurrentRun(result.approveWorkflow);
    setStepRuns(result.approveWorkflow.stepRuns || []);
    setMessage('Approval accepted. Workflow resumed.');
    setRunLog((prev) => [...prev, 'Approval granted and workflow resumed.']);
  };

  const triggerWebhook = async () => {
    const result = await graphqlRequest(
      `
        mutation TriggerWebhook($workflowId: String!, $userId: String!, $secret: String!) {
          triggerWebhook(workflowId: $workflowId, userId: $userId, secret: $secret)
        }
      `,
      {
        workflowId: workflow.id,
        userId: selectedUserId,
        secret: 'demo-secret',
      }
    );

    if (result.triggerWebhook) {
      setMessage('Webhook trigger accepted.');
      setRunLog((prev) => [...prev, 'Webhook trigger accepted by backend.']);
    }
  };

  const addDefaultStep = () => {
    setWorkflows((prev) => prev.map((item) => item.id === activeWorkflowId ? {
      ...item,
      steps: [...(item.steps || []), {
        id: `custom-${Date.now()}`,
        type: 'http_request',
        name: 'Custom action',
        config: { url: 'https://api.example.com/status', method: 'GET' },
      }],
    } : item));
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <h1>FlowForge</h1>

        <div className="panel-block">
          <label>Organization</label>
          <select value={selectedOrgId} onChange={(e) => {
            setSelectedOrgId(e.target.value);
            const org = orgs.find((item) => item.id === e.target.value);
            setSelectedUserId(org?.users?.[0]?.id || 'u1');
          }}>
            {orgs.map((org) => (
              <option key={org.id} value={org.id}>{org.name}</option>
            ))}
          </select>
        </div>

        <div className="panel-block">
          <label>Current user</label>
          <select value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)}>
            {selectedOrg?.users?.map((user) => (
              <option key={user.id} value={user.id}>{user.id} • {user.role}</option>
            ))}
          </select>
        </div>

        <div className="panel-block quota-box">
          <span>Usage quota</span>
          <strong>{selectedOrg?.quotaUsed ?? 0} / {selectedOrg?.quotaLimit ?? 0}</strong>
        </div>

        <div className="panel-block info-box">
          <span>Role</span>
          <strong>{userRole}</strong>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div>
            <h2>{workflow?.name || 'Workflow Builder'}</h2>
            <small>Trigger: {workflow?.triggerType || triggerType}</small>
          </div>

          <div className="actions">
            {userRole !== 'viewer' && (
              <>
                <button onClick={() => runWorkflow('manual')}>Run manually</button>
                <button className="secondary" onClick={() => triggerWebhook()}>Trigger webhook</button>
              </>
            )}
            {paused && userRole !== 'viewer' && (
              <button className="approve" onClick={approveCurrentStep}>Approve step</button>
            )}
          </div>
        </header>

        <section className="card builder-card">
          <div className="builder-header">
            <h3>Workflow Builder</h3>
            <button className="secondary" onClick={addDefaultStep}>+ Add step</button>
          </div>

          <div className="workflow-list">
            {workflows.map((item) => (
              <button
                key={item.id}
                className={`workflow-item ${item.id === activeWorkflowId ? 'selected' : ''}`}
                onClick={() => setActiveWorkflowId(item.id)}
              >
                {item.name}
              </button>
            ))}
          </div>

          {workflow && (
            <div className="steps-grid">
              {workflow.steps?.map((step, index) => (
                <div key={step.id} className="step-card">
                  <div className="step-header">
                    <span className="badge">{index + 1}</span>
                    <strong>{step.type}</strong>
                  </div>
                  <p>{step.name}</p>
                  <div className="step-config">{JSON.stringify(step.config || {})}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card summary">
          <h3>Execution summary</h3>
          <div className="status-row">
            <span>Run state</span>
            <strong>{currentRun?.status || 'idle'}</strong>
          </div>
          <div className="status-row">
            <span>Trigger type</span>
            <strong>{triggerType}</strong>
          </div>
          <div className="status-row">
            <span>Current org</span>
            <strong>{selectedOrg?.name || 'None'}</strong>
          </div>
        </section>

        <section className="card log-card">
          <h3>Live workflow log</h3>
          <div className="log-list">
            {runLog.length === 0 ? (
              <p className="muted">No run started yet.</p>
            ) : (
              runLog.map((line, index) => (
                <div className="log-entry" key={`${line}-${index}`}>{line}</div>
              ))
            )}
          </div>
          {message && <div className="notice">{message}</div>}
        </section>

        {stepRuns.length > 0 && (
          <section className="card">
            <h3>Step progress</h3>
            <div className="step-progress">
              {stepRuns.map((step) => (
                <div key={step.id} className={`progress-item ${step.status}`}>
                  <span>{step.name}</span>
                  <strong>{step.status}</strong>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
