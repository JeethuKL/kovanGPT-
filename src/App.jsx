import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import './index.css';
import suggestionData from './suggestions.json';

const API_URL = 'http://192.168.0.138:11434/api/generate';

// Simple SVGs
const ArrowUpIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="19" x2="12" y2="5"></line>
    <polyline points="5 12 12 5 19 12"></polyline>
  </svg>
);

const StopIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <rect x="6" y="6" width="12" height="12"></rect>
  </svg>
);

const PlusIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="5" x2="12" y2="19"></line>
    <line x1="5" y1="12" x2="19" y2="12"></line>
  </svg>
);

const MessageSquareIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
  </svg>
);

const AlertIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"></circle>
    <line x1="12" y1="8" x2="12" y2="12"></line>
    <line x1="12" y1="16" x2="12.01" y2="16"></line>
  </svg>
);

const TrashIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"></polyline>
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
  </svg>
);

const EditIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
  </svg>
);

function App() {
  const [userName, setUserName] = useState('');
  const [inputName, setInputName] = useState('');
  const [sessions, setSessions] = useState([]);
  const [currentSessionId, setCurrentSessionId] = useState(null);
  const [inputMessage, setInputMessage] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isWaitingForFirstChunk, setIsWaitingForFirstChunk] = useState(false);
  const [networkError, setNetworkError] = useState(false);
  const [abortController, setAbortController] = useState(null);
  const [currentSuggestions, setCurrentSuggestions] = useState([]);
  
  const messagesEndRef = useRef(null);

  // Load from local storage on mount
  useEffect(() => {
    const storedName = localStorage.getItem('kovanGPT_name');
    if (storedName) setUserName(storedName);

    const storedSessions = localStorage.getItem('kovanGPT_sessions');
    if (storedSessions) {
      const parsed = JSON.parse(storedSessions);
      setSessions(parsed);
      if (parsed.length > 0) {
        setCurrentSessionId(parsed[0].id);
      }
    }
  }, []);

  // Save sessions to local storage
  useEffect(() => {
    if (sessions.length > 0) {
      localStorage.setItem('kovanGPT_sessions', JSON.stringify(sessions));
    }
  }, [sessions]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessions, currentSessionId, isGenerating, isWaitingForFirstChunk]);

  // Shuffle suggestions when session changes or is empty
  useEffect(() => {
    const shuffled = [...suggestionData].sort(() => 0.5 - Math.random());
    setCurrentSuggestions(shuffled.slice(0, 4));
  }, [currentSessionId]);

  const handleNameSubmit = (e) => {
    e.preventDefault();
    if (inputName.trim()) {
      setUserName(inputName.trim());
      localStorage.setItem('kovanGPT_name', inputName.trim());
    }
  };

  const createNewSession = () => {
    // Prevent creating duplicate empty "New Chat" sessions
    if (sessions.length > 0 && sessions[0].messages.length === 0) {
      setCurrentSessionId(sessions[0].id);
      return;
    }
    
    const newSession = {
      id: Date.now().toString(),
      title: 'New Chat',
      messages: []
    };
    setSessions([newSession, ...sessions]);
    setCurrentSessionId(newSession.id);
    setNetworkError(false);
  };

  const deleteSession = (e, id) => {
    e.stopPropagation();
    if (window.confirm('Are you sure you want to delete this chat? This action cannot be undone.')) {
      const updatedSessions = sessions.filter(s => s.id !== id);
      setSessions(updatedSessions);
      if (currentSessionId === id) {
        setCurrentSessionId(updatedSessions.length > 0 ? updatedSessions[0].id : null);
      }
    }
  };

  const editMessage = (content) => {
    setInputMessage(content);
  };

  const currentSession = sessions.find(s => s.id === currentSessionId);

  const stopGeneration = () => {
    if (abortController) {
      abortController.abort();
      setAbortController(null);
      setIsGenerating(false);
      setIsWaitingForFirstChunk(false);
    }
  };

  const sendMessage = async () => {
    if (!inputMessage.trim() || isGenerating) return;

    setNetworkError(false);
    let session = currentSession;
    
    // Create a new session if none exists
    if (!session) {
      const newSession = {
        id: Date.now().toString(),
        title: inputMessage.slice(0, 30) + (inputMessage.length > 30 ? '...' : ''),
        messages: []
      };
      setSessions([newSession, ...sessions]);
      setCurrentSessionId(newSession.id);
      session = newSession;
    } else if (session.messages.length === 0) {
      // Update title based on first message
      const updatedSessions = sessions.map(s => 
        s.id === session.id 
          ? { ...s, title: inputMessage.slice(0, 30) + (inputMessage.length > 30 ? '...' : '') } 
          : s
      );
      setSessions(updatedSessions);
      session.title = inputMessage.slice(0, 30) + (inputMessage.length > 30 ? '...' : '');
    }

    const userMsg = { role: 'user', content: inputMessage };
    const newMessages = [...session.messages, userMsg];
    
    // Update local state before API call
    setSessions(prev => prev.map(s => 
      s.id === session.id ? { ...s, messages: newMessages } : s
    ));
    
    setInputMessage('');
    setIsGenerating(true);
    setIsWaitingForFirstChunk(true);

    const controller = new AbortController();
    setAbortController(controller);

    let isTimeout = false;
    const timeoutId = setTimeout(() => {
      isTimeout = true;
      controller.abort();
    }, 60000); // Wait 60 seconds to allow the AI model to load into memory on the server

    try {
      // Construct prompt with history
      let promptStr = `System: You are KovanGPT, a helpful personalized AI assistant developed by Kovan Labs. The user's name is ${userName}. Always be polite and personalize your responses using their name when appropriate.\n\n`;
      
      // Add sliding window of last 6 messages for context
      const contextMessages = newMessages.slice(-6);
      for (const msg of contextMessages) {
        promptStr += `${msg.role === 'user' ? 'User' : 'KovanGPT'}: ${msg.content}\n`;
      }
      promptStr += `KovanGPT:`;

      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gemma:2b',
          prompt: promptStr,
          stream: true
        }),
        signal: controller.signal
      });
      
      // If we got headers, clear the connection timeout
      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error('Network response was not ok');
      }

      // Add empty model message
      setSessions(prev => prev.map(s => {
        if (s.id === session.id) {
          return { ...s, messages: [...s.messages, { role: 'model', content: '' }] };
        }
        return s;
      }));

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let done = false;
      let modelReply = '';

      while (!done) {
        const { value, done: readerDone } = await reader.read();
        done = readerDone;
        if (value) {
          // As soon as we get the first data chunk, we stop the loading indicator
          setIsWaitingForFirstChunk(false);

          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split('\n').filter(line => line.trim());
          
          for (const line of lines) {
            try {
              const parsed = JSON.parse(line);
              if (parsed.response) {
                modelReply += parsed.response;
                
                // Update the last message in real-time
                setSessions(prev => prev.map(s => {
                  if (s.id === session.id) {
                    const updatedMessages = [...s.messages];
                    updatedMessages[updatedMessages.length - 1].content = modelReply;
                    return { ...s, messages: updatedMessages };
                  }
                  return s;
                }));
              }
            } catch (e) {
              console.error('Error parsing JSON chunk', e);
            }
          }
        }
      }

      if (!modelReply.trim()) {
        // Handle empty response
        setSessions(prev => prev.map(s => {
          if (s.id === session.id) {
            const updatedMessages = [...s.messages];
            updatedMessages[updatedMessages.length - 1].content = "Error: The model returned an empty response. Please try again.";
            updatedMessages[updatedMessages.length - 1].isError = true;
            return { ...s, messages: updatedMessages };
          }
          return s;
        }));
      }
    } catch (error) {
      clearTimeout(timeoutId);
      if (error.name === 'AbortError') {
        if (isTimeout) {
          setNetworkError(true);
        } else {
          console.log('Generation stopped by user');
        }
      } else {
        console.error('API Error:', error);
        setNetworkError(true);
      }
    } finally {
      setIsGenerating(false);
      setIsWaitingForFirstChunk(false);
      setAbortController(null);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  if (!userName) {
    return (
      <div className="onboarding-container">
        <div className="onboarding-card">
          <div className="onboarding-logo">
            <img src="/logo.svg" alt="Kovan Logo" style={{ width: '100%', height: 'auto' }} />
          </div>
          <h1>Welcome to KovanGPT</h1>
          <p>Please enter your name to personalize your experience.</p>
          <form onSubmit={handleNameSubmit}>
            <input 
              type="text" 
              className="onboarding-input"
              placeholder="Your name..." 
              value={inputName}
              onChange={(e) => setInputName(e.target.value)}
              autoFocus
            />
            <button type="submit" className="onboarding-btn" disabled={!inputName.trim()}>
              Get Started
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-header">
          <div style={{ padding: '0.5rem', marginBottom: '1rem', display: 'flex', justifyContent: 'center' }}>
            <div style={{ backgroundColor: 'white', padding: '0.5rem', borderRadius: '0.5rem' }}>
              <img src="/logo.svg" alt="Kovan Logo" style={{ maxWidth: '140px', height: 'auto', display: 'block' }} />
            </div>
          </div>
          <button className="new-chat-btn" onClick={createNewSession}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <PlusIcon /> New chat
            </div>
          </button>
        </div>
        
        <div className="session-list">
          {sessions.map(session => (
            <div 
              key={session.id} 
              className={`session-item ${session.id === currentSessionId ? 'active' : ''}`}
              onClick={() => setCurrentSessionId(session.id)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', overflow: 'hidden' }}>
                  <MessageSquareIcon />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{session.title}</span>
                </div>
                <button className="delete-btn" onClick={(e) => deleteSession(e, session.id)} title="Delete chat">
                  <TrashIcon />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <a href="https://kovanlabs.com/" target="_blank" rel="noopener noreferrer" className="brand-link">
            Kovan Labs
          </a>
          <div style={{ color: 'var(--text-secondary)' }}>Hello, {userName}</div>
        </div>
      </aside>

      {/* Main Chat */}
      <main className="main-chat">
        <header className="chat-header">
          <div style={{ fontWeight: 'bold' }}>KovanGPT</div>
          <select 
            className="model-select" 
            value="gemma:2b"
            onChange={(e) => {
              // React doesn't easily fire onChange for disabled options, 
              // but we keep the structure ready for when options are selectable.
            }}
            title="Select AI Model"
          >
            <option value="gemma:2b">gemma:2b</option>
            <option value="cooking" disabled>Cooking bigger...</option>
          </select>
        </header>

        <div className="messages-container">
          {networkError && (
            <div className="network-error">
              <AlertIcon />
              <div>
                <strong>Connection Error:</strong> Could not reach the AI server (192.168.0.138). You might not be on the office network.
              </div>
            </div>
          )}

          {!currentSession || currentSession.messages.length === 0 ? (
            <div className="empty-state">
              <div className="empty-logo">
                <img src="/logo.svg" alt="Kovan Logo" />
              </div>
              <h2>How can I help you today, {userName}?</h2>
              
              <div className="suggestions">
                {currentSuggestions.map((suggestion, idx) => (
                  <div key={idx} className="suggestion-card" onClick={() => setInputMessage(suggestion.prompt)}>
                    <div className="suggestion-title">{suggestion.title}</div>
                    <div className="suggestion-desc">{suggestion.desc}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            currentSession.messages.map((msg, idx) => (
              <div key={idx} className={`message-wrapper ${msg.role}`}>
                <div className="message-content">
                  <div className={`avatar ${msg.role}`}>
                    {msg.role === 'user' ? (
                      userName.charAt(0).toUpperCase()
                    ) : (
                      <img src="/logo.svg" alt="Model" style={{ width: '80%', height: 'auto' }} />
                    )}
                  </div>
                  <div className={`message-text ${msg.isError ? 'error-text' : ''}`}>
                    {msg.content ? (
                      msg.role === 'user' ? (
                        msg.content
                      ) : (
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {msg.content}
                        </ReactMarkdown>
                      )
                    ) : (
                      // Only show this empty wrapper if we aren't waiting for the first chunk
                      !isWaitingForFirstChunk && (
                        <div className="typing-indicator">
                          <div className="dot"></div>
                          <div className="dot"></div>
                          <div className="dot"></div>
                        </div>
                      )
                    )}
                  </div>
                  {msg.role === 'user' && (
                    <button className="edit-msg-btn" onClick={() => editMessage(msg.content)} title="Edit prompt">
                      <EditIcon />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}

          {isWaitingForFirstChunk && (
            <div className="message-wrapper model">
              <div className="message-content">
                <div className="avatar model">
                  <img src="/logo.svg" alt="Model" style={{ width: '80%', height: 'auto' }} />
                </div>
                <div className="message-text" style={{ display: 'flex', alignItems: 'center' }}>
                  <div className="loading-indicator">
                    <div className="loading-bar"></div>
                    <div className="loading-bar"></div>
                    <div className="loading-bar"></div>
                    <div className="loading-bar"></div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        <div className="input-area">
          <div className="input-container">
            <textarea
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Message KovanGPT..."
              rows={1}
            />
            <button 
              className={`send-btn ${isGenerating ? 'stop' : ''}`} 
              onClick={isGenerating ? stopGeneration : sendMessage}
              disabled={!inputMessage.trim() && !isGenerating}
              title={isGenerating ? "Stop generating" : "Send message"}
            >
              {isGenerating ? <StopIcon /> : <ArrowUpIcon />}
            </button>
          </div>
          <div className="footer-text">
            KovanGPT can make mistakes. Verify important information. Works only within office network.
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
