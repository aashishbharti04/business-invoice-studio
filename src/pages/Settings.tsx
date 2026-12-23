import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, exportBackup, importBackup, today } from '../lib/db'
import { download } from '../lib/files'
import { DropFile, ErrorBox, Head, message } from '../ui'

export default function Settings() {
  const log = useLiveQuery(() => db.audit.reverse().limit(200).toArray()) ?? []
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  return (
    <>
      <Head title="Backup & activity" />
      <ErrorBox text={error} />
      {ok && <div className="issue passed" role="status">{ok}</div>}
      <div className="card"><h2>Backup</h2>
        <p>Your data is stored only in this browser on this device. Clearing browser data deletes it, so download a backup regularly.</p>
        <button className="primary" onClick={async () => {
          try { download(await exportBackup(), `invoice-studio-${today()}.json`) } catch (e) { setError(message(e)) }
        }}>Download backup</button></div>
      <div className="card"><h2>Restore</h2>
        {file ? (
          <><p>Restore <b>{file.name}</b>? It replaces everything stored in this browser now.</p>
            <div className="row"><button className="danger" onClick={async () => {
              setError(''); setOk('')
              try { await importBackup(await file.text()); setOk('Backup restored.') } catch (e) { setError(message(e)) }
              setFile(undefined)
            }}>Replace my data</button><button onClick={() => setFile(undefined)}>Cancel</button></div></>
        ) : <DropFile accept=".json" onFile={setFile}>Drop a backup file here</DropFile>}</div>
      <div className="card"><h2>Activity</h2>
        {log.length ? <div className="scroll"><table><thead><tr><th>When</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>{log.map((a) => <tr key={a.id}><td>{new Date(a.at).toLocaleString()}</td><td>{a.action}</td><td>{a.detail}</td></tr>)}</tbody></table></div>
          : <p className="muted">No activity yet.</p>}</div>
    </>
  )
}
