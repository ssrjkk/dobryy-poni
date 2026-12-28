import { snapshot, db } from './store.js'
console.log(await snapshot())
db.close()
