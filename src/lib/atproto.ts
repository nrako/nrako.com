/**
 * The AT Protocol repositories as the sync reads and writes them. Only
 * `signIn` takes a credential.
 */

import { AtpAgent } from '@atproto/api'

import { parseRecordUri } from './standardSite.ts'
import type {
  FetchDeployed,
  RecordReader,
  RecordWriter,
  RepositoryRecord,
} from './standardSiteSync.ts'

/** Finds the server that holds the repository of an account */
export type FindServer = (did: string) => Promise<string>

/** The server of an account, as the directory of its DID says it */
export const findServer: FindServer = async (did) => {
  if (!did.startsWith('did:plc:')) {
    throw new Error(`Cannot find the server of ${did}: only did:plc is read`)
  }
  const response = await fetch(`https://plc.directory/${did}`)
  if (!response.ok) {
    throw new Error(
      `Cannot find the server of ${did}: the directory answers ${response.status}`,
    )
  }
  const { service = [] } = (await response.json()) as {
    service?: { id: string; serviceEndpoint: unknown }[]
  }
  const server = service.find(({ id }) => id.endsWith('#atproto_pds'))
  if (typeof server?.serviceEndpoint !== 'string') {
    throw new Error(`Cannot find the server of ${did}: its DID names none`)
  }
  return server.serviceEndpoint
}

/** The answer of a server to a query, as JSON */
async function query(
  server: string,
  method: string,
  parameters: Record<string, string>,
): Promise<Response> {
  const url = new URL(`/xrpc/${method}`, server)
  url.search = new URLSearchParams(parameters).toString()
  return fetch(url)
}

async function failure(what: string, response: Response): Promise<Error> {
  return new Error(
    `Cannot read ${what}: ${response.status} ${await response.text()}`,
  )
}

/**
 * Reads records from the servers that hold them. They are read as the JSON
 * they are sent as, which is what the sync compares.
 */
export function recordReader(find: FindServer = findServer): RecordReader {
  return {
    async get(uri) {
      const { did, collection, rkey } = parseRecordUri(uri)
      const response = await query(
        await find(did),
        'com.atproto.repo.getRecord',
        { repo: did, collection, rkey },
      )
      if (response.ok) return (await response.json()) as RepositoryRecord

      // Only this error says that there is no such record
      const body = await response.clone().text()
      if (response.status === 400 && body.includes('"RecordNotFound"')) {
        return undefined
      }
      throw await failure(uri, response)
    },

    async list(did, collection) {
      const server = await find(did)
      const records: RepositoryRecord[] = []
      let cursor: string | undefined
      do {
        const response = await query(server, 'com.atproto.repo.listRecords', {
          repo: did,
          collection,
          limit: '100',
          ...(cursor && { cursor }),
        })
        if (!response.ok) {
          throw await failure(`the ${collection} records of ${did}`, response)
        }
        const page = (await response.json()) as {
          records: RepositoryRecord[]
          cursor?: string
        }
        records.push(...page.records)
        cursor = page.records.length > 0 ? page.cursor : undefined
      } while (cursor)
      return records
    },
  }
}

/** Signs in to an account, to write its records */
export async function signIn(
  did: string,
  password: string,
  find: FindServer = findServer,
): Promise<RecordWriter> {
  const agent = new AtpAgent({ service: await find(did) })
  await agent.login({ identifier: did, password })
  if (agent.session?.did !== did) {
    throw new Error(`Signed in to another account than ${did}`)
  }

  return {
    async uploadBlob(bytes, mimeType) {
      const { data } = await agent.uploadBlob(bytes, { encoding: mimeType })
      const { ref, size } = data.blob
      return {
        $type: 'blob',
        ref: { $link: ref.toString() },
        mimeType: data.blob.mimeType,
        size,
      }
    },
    async put(uri, value, current) {
      const { collection, rkey } = parseRecordUri(uri)
      await agent.com.atproto.repo.putRecord({
        repo: did,
        collection,
        rkey,
        record: value,
        swapRecord: current,
      })
    },
    async delete(uri, current) {
      const { collection, rkey } = parseRecordUri(uri)
      await agent.com.atproto.repo.deleteRecord({
        repo: did,
        collection,
        rkey,
        swapRecord: current,
      })
    },
  }
}

/** Reads the pages of a deployed site as they answer */
export function deployedSite(url: string): FetchDeployed {
  return async (path) => {
    const response = await fetch(new URL(path, url), {
      redirect: 'manual',
      headers: { 'cache-control': 'no-cache' },
    })
    return { status: response.status, body: await response.text() }
  }
}
