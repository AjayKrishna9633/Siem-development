// Which stored technique ids belong to a technique.
export interface ITechniqueMatch {
  ids: string[];
  // Any sub-technique of these belongs too, listed by MITRE or not...
  parents: string[];
  // ...except these, which MITRE moved to another technique.
  except: string[];
}
